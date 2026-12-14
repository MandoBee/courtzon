# Paymob Integration

## Provider

- **Provider**: Paymob (Egypt)
- **API Base**: `https://accept.paymob.com`
- **Sandbox/Live**: Same URL — controlled by API key type (test vs live keys)
- **Payment Flow**: Intention API → Unified Checkout redirect

## Credentials

| Variable | Purpose | Current Mode |
|----------|---------|-------------|
| `PAYMOB_SECRET` | Intention API secret key | Sandbox (`egy_sk_test_...`) |
| `PAYMOB_API_KEY` | Accept API / refund auth token | Sandbox |
| `PAYMOB_PUBLIC_KEY` | Unified Checkout public key | Sandbox (`egy_pk_test_...`) |
| `VITE_PAYMOB_PUBLIC_KEY` | Frontend build-time public key | Same as PUBLIC_KEY |
| `PAYMOB_HMAC_SECRET` | Webhook HMAC verification | **Not committed.** Obtain the Test/Live HMAC secret securely from the Paymob dashboard or the deployment secret store and inject it via the environment; never commit it. |
| `PAYMOB_MERCHANT_ID` | Integration ID | `5663993` |

### Before LIVE Launch

1. Replace ALL sandbox credentials with live keys from Paymob Dashboard
2. Set `PAYMOB_SANDBOX=false`
3. Verify HMAC secret matches live dashboard
4. Rebuild and deploy Docker images

## Intention API Flow

```
POST https://accept.paymob.com/v1/intention/
Authorization: Token {PAYMOB_SECRET}
Content-Type: application/json

{
  "amount": 100,              // cents (EGP)
  "currency": "EGP",
  "payment_methods": [5663993],
  "billing_data": { ... },
  "customer": { ... },
  "special_reference": "order_123_1234567890",
  "notification_url": "https://api.courtzon.cloud/payments/webhook",
  "redirection_url": "https://courtzon.cloud/payment-result"
}
```

Response:
```json
{
  "id": "pi_test_...",
  "client_secret": "egy_csk_test_...",
  "intention_order_id": "558463721"
}
```

## Webhook Verification

Source of truth for this section: `backend/src/shared/services/gateway/paymob-gateway.ts`
(`verifyWebhook`) and `backend/src/shared/services/gateway/__tests__/paymob-webhook-hmac.spec.ts`.

The digest is **not** computed over the raw request body and **not** over `JSON.stringify(obj)`. It is computed
over **ordered field values** concatenated with **no separators and no keys**, then HMAC-SHA512 with
`PAYMOB_HMAC_SECRET`, encoded as lowercase hex.

### Intention API Webhook (Primary)

- Selected when the payload contains an `obj` object.
- HMAC is sent as the query parameter `?hmac=<signature>`.
- Field order (20 values, exactly as implemented):
  1. `obj.amount_cents` 2. `obj.created_at` 3. `obj.currency` 4. `obj.error_occured`
  5. `obj.has_parent_transaction` 6. `obj.id` 7. `obj.integration_id` 8. `obj.is_3d_secure`
  9. `obj.is_auth` 10. `obj.is_capture` 11. `obj.is_refunded` 12. `obj.is_standalone_payment`
  13. `obj.is_voided` 14. `obj.order.id` 15. `obj.owner` 16. `obj.pending`
  17. `obj.source_data.pan` 18. `obj.source_data.sub_type` 19. `obj.source_data.type` 20. `obj.success`
- `null`/`undefined` values (including a missing `order` or `source_data` object) are serialized as an empty
  string.
- The computed digest is compared with the supplied signature using exact string equality. A missing or empty
  `PAYMOB_HMAC_SECRET` fails closed (the webhook is rejected), and a non-string signature is normalized to an
  empty string rather than throwing.
- Priority: the query parameter `hmac` is checked BEFORE the `x-paymob-signature` header.

### Accept API Webhook (Legacy)

- Selected when the payload has no `obj` (flat payload).
- HMAC is sent as the header `x-paymob-signature` (the controller also accepts `x-fawry-signature` as a
  fallback).
- Field order (23 values, exactly as implemented):
  1. `amount_cents` 2. `created_at` 3. `currency` 4. `error_occured`
  5. `has_parent_transaction` 6. `id` 7. `integration_id` 8. `is_3d_secure`
  9. `is_auth` 10. `is_capture` 11. `is_refunded` 12. `is_standalone_payment`
  13. `is_voided` 14. `order.id` 15. `order.created_at` 16. `order.merchant_order_id`
  17. `owner` 18. `pending` 19. `refunded_amount_cents` 20. `source_data.pan`
  21. `source_data.sub_type` 22. `source_data.type` 23. `success`
- Only used for legacy Accept API transactions.

> Uncertainty note: the Intention (20-value) order was confirmed against the official Paymob Transaction POST HMAC
> contract in Round 2.1 (Algorithm: HMAC-SHA512; values concatenated in order without separators). The Accept
> (23-value) order remains verified against the **current implementation and its unit tests** only (tracked as
> **B7 / P5-05**) — never change one side silently.

### Callback classification (Round 2.2)

`backend/src/modules/payment/domain/paymob-webhook-classification.ts` classifies every callback after HMAC
verification and before any payment lookup. Only values from the signed contract decide the kind:

| Signed evidence | Kind |
|-----------------|------|
| `is_refunded: true` | `refund` |
| `is_voided: true` | `void` |
| `is_capture: true` **and** `has_parent_transaction: true` | `capture` |
| `has_parent_transaction: true` without a signed kind | `ambiguous` (child transaction) |
| more than one of refund/void/capture | `ambiguous` (contradictory) |
| `is_refund` and/or `parent_transaction` only (unsigned) | `ambiguous` |
| none of the above | `charge` (existing behaviour, unchanged) |

- `is_refund` and `parent_transaction` are **not** part of the signed list. They are recorded as diagnostic hints only:
  a payload that carries them without a signed indicator is `ambiguous` — it is never treated as a charge and never as
  a refund.
- A Capture is only recognised together with a parent transaction; the local system has no capture finalization, so a
  capture callback is quarantined rather than applied.
- Every non-charge kind is **quarantined**: `200` acknowledged, structured log with the signed fields and unsigned
  hints, **no** payment/allocation/refund/accounting mutation, **no** provider request and **no** Redis replay marker.
  A quarantined delivery must stay investigable, and writing a marker for an unreconciled event would turn a later
  delivery into a false duplicate.

#### Refund callback correlation — minimum evidence required

Automatic refund reconciliation stays disabled until the provider contract (or an authorized Sandbox capture)
supplies all of:

1. a signed field that identifies the **original payment transaction**;
2. a signed **refund transaction id** that can be persisted with the intent;
3. the signed **refund amount + currency**;
4. a persisted `allocationId` + `idempotencyKey` on the durable refund intent (today `RefundIntent` stores neither), or
   an equivalent refund-id lookup API.

`parent_transaction` (unsigned) and `refunded_amount_cents` (an aggregate that is not signed for the Transaction
callback) are explicitly **not** sufficient. Until this evidence exists the callback is quarantined, never applied, and
the existing financial state is preserved.

## Sandbox Test Cards

Current Paymob Test Credentials documentation (updated 2026-06-01,
`https://developers.paymob.com/paymob-docs/need-help/setup-guides/test-credentials`):

| Network | Card Number | Expiry | CVV |
|---------|-------------|--------|-----|
| Mastercard | 5123456789012346 | 01/39 | 123 |
| Mastercard | 5123450000000008 | 01/39 | 123 |
| Visa | 4111111111111111 | 01/39 | 123 |

The legacy Visa card `4987654321098769` (`12/28`) is no longer listed by Paymob; a
2026-12-14 Sandbox attempt returned `AUTHENTICATION_NOT_SUPPORTED` for it.
Sandbox Mobile Wallet test number: `01010101010` (MPIN `123456`, OTP `123456`).

## Payment URL

```
https://eg.checkout.paymob.com/unifiedcheckout/?publicKey={PUBLIC_KEY}&clientSecret={CLIENT_SECRET}
```
