import { test, expect } from '../../fixtures/auth.fixture';
import {
  testCourts,
  organisationPayload,
  branchPayload,
  bookingPayload,
} from '../../data/courts';
import {
  insertOrganisation,
  insertBranch,
  insertResource,
  query,
} from '../../helpers/database';
import { api } from '../../helpers/api';

// CZ-033 Phase B safety: this suite is BLOCKED on Paymob Sandbox (C1 / CZ-E01 / P5-05).
// A group-level skip is required instead of an in-body `test.skip()`: the
// `authenticatedPlayer` fixture inserts a user, grants the player role, and performs a
// real login (server-side session write) BEFORE the test body runs. `test.describe.skip`
// prevents fixture setup, so no MySQL write and no login request can occur.
test.describe.skip('Payment Flow', () => {

  test('card booking: prepare succeeds, card lifecycle blocked by Paymob Sandbox key', async ({ authenticatedPlayer }) => {
    const { user } = authenticatedPlayer;

    const loginRes = await api.login(user.phoneNumber, user.password);
    expect(loginRes.status).toBe(200);

    const [rows] = await query<any>(
      'SELECT id FROM users WHERE phone_number = ?',
      [user.phoneNumber],
    );
    const userId = rows[0]?.id;
    expect(userId).toBeDefined();

    const orgId = await insertOrganisation(organisationPayload(userId));
    const branchId = await insertBranch(branchPayload(orgId));
    // The shared "tennisCourt" fixture uses resourceTypeId 1 (Football Pitch,
    // default_slot_duration = 90), so a 60-minute card prepare range produces
    // zero complete slots and returns 409 before the gateway is called. Use the
    // real Tennis Court type (id 3, 60 min) for this card scenario only.
    const resourceId = await insertResource({
      ...testCourts.tennisCourt(branchId),
      resourceTypeId: 3,
    });

    // 10:00–11:00 (+3 days) is a complete slot on this resource. The old
    // `prepareBookingPayload` (14:00, +5 days) returned CONFLICT before payment.
    const booking = {
      ...bookingPayload(resourceId, branchId),
      paymentMethod: 'card' as const,
      returnUrl: 'http://localhost:5173/bookings',
    };
    const prepareRes = await api.prepareBooking(booking);
    expect(prepareRes.status).toBe(200);
    // POST /bookings/prepare never returns a booking id — the booking is only
    // created after gateway confirmation. The stale `data.id` assertion made
    // this test navigate to /bookings/undefined/payment.
    expect(prepareRes.data?.prepareId).toBeTruthy();
    expect(prepareRes.data?.paymentId).toBeTruthy();

    // C1 / CZ-E01 / CZ-D01 / P5-05: the Paymob Sandbox Test public key is
    // rejected by the card-element endpoint (403), so the Pixel iframe cannot
    // render. The server-side intention above is executed and proven, but the
    // charge / webhook / booking / ledger lifecycle cannot be completed in this
    // environment. The legacy page this spec targeted
    // (`/bookings/:id/payment`) does not exist in the current UI either — card
    // payment is rendered inside BookingModal. Report BLOCKED, never PASS.
    // Re-enable the card lifecycle only after an accepted Test public key and
    // a reachable non-Live webhook endpoint are supplied by the owner.
    test.skip(true, 'Paymob Sandbox public key 403 (CZ-E01/P5-05) — card lifecycle BLOCKED');
  });

});
