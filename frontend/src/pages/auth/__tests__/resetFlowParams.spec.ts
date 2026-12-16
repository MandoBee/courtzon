import { describe, expect, it } from 'vitest';
import { readResetEmail, readResetToken, resetPasswordPath, temporaryResetPath } from '../resetFlowParams';

describe('PLF-01 password-reset flow URL fragments', () => {
  it('reads reset tokens from the URL fragment and keeps legacy query fallback', () => {
    expect(readResetToken('#token=abc123', '')).toBe('abc123');
    expect(readResetToken('', 'token=legacy456')).toBe('legacy456');
    expect(readResetToken('', '')).toBe('');
  });

  it('reads temporary-reset email from the URL fragment and keeps legacy query fallback', () => {
    expect(readResetEmail('#email=player%40courtzon.test', '')).toBe('player@courtzon.test');
    expect(readResetEmail('', 'email=legacy%40courtzon.test')).toBe('legacy@courtzon.test');
    expect(readResetEmail('', '')).toBe('');
  });

  it('builds reset paths using fragments, never query strings', () => {
    expect(resetPasswordPath('tok/en?')).toBe('/reset-password#token=tok%2Fen%3F');
    expect(temporaryResetPath('user+tag@courtzon.test')).toBe(
      '/temporary-reset-password#email=user%2Btag%40courtzon.test',
    );
  });
});
