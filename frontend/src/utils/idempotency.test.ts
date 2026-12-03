import { describe, it, expect } from 'vitest';
import { keyForOperation, operationFingerprint, newIdempotencyKey } from './idempotency';

/**
 * B38-R2 — client key lifecycle.
 *
 * A key is stable while the operation is unresolved and identical payloads are
 * retried; any payload change starts a genuinely new operation.
 */
describe('idempotency key lifecycle', () => {
  it('generates a unique key per call', () => {
    const a = newIdempotencyKey();
    const b = newIdempotencyKey();
    expect(a).toBeTruthy();
    expect(a).not.toBe(b);
  });

  it('reuses the key for the identical payload (retry)', () => {
    const fingerprint = operationFingerprint([250, 'card']);
    const first = keyForOperation(null, fingerprint);
    const retry = keyForOperation(first, fingerprint);

    expect(retry.key).toBe(first.key);
    expect(retry.fingerprint).toBe(first.fingerprint);
  });

  it('starts a new key when the payload changes', () => {
    const first = keyForOperation(null, operationFingerprint([250, 'card']));
    const changed = keyForOperation(first, operationFingerprint([300, 'card']));

    expect(changed.key).not.toBe(first.key);
  });

  it('hashing is null-safe and treats null/undefined/empty identically', () => {
    expect(operationFingerprint([1, null, undefined, 'x'])).toBe('1|||x');
    expect(operationFingerprint([1, null])).toBe(operationFingerprint([1, '']));
    expect(operationFingerprint([1, 2])).not.toBe(operationFingerprint([1, 3]));
  });

  it('starts a new key when the previous operation was cleared (explicit cancel)', () => {
    const fingerprint = operationFingerprint([250, 'card']);
    const first = keyForOperation(null, fingerprint);
    const afterCancel = keyForOperation(null, fingerprint);

    expect(afterCancel.key).not.toBe(first.key);
  });
});
