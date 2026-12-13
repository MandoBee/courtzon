import { describe, it, expect } from 'vitest';
import {
  AUTOMATED_PAYMOB_OUTBOUND_DISABLE_ENV_VAR,
  isAutomatedPaymobOutboundDisabled,
} from '../automated-paymob-outbound.js';

/**
 * Round 2.10I/J — automated Paymob outbound isolation flag.
 *
 * Only the literal string `'1'` disables the targeted automated paths. Every
 * other value preserves the existing behaviour, so an accidental `'true'` or
 * `'01'` can never silently suppress polling/refunds.
 */
describe('automated Paymob outbound isolation flag', () => {
  const flag = (value?: string) => ({
    [AUTOMATED_PAYMOB_OUTBOUND_DISABLE_ENV_VAR]: value,
  } as NodeJS.ProcessEnv);

  it('disables only for the literal value "1"', () => {
    expect(isAutomatedPaymobOutboundDisabled(flag('1'))).toBe(true);
  });

  it.each(['0', 'true', '01', '', 'yes', 'TRUE'])(
    'preserves normal behaviour for %j',
    (value) => {
      expect(isAutomatedPaymobOutboundDisabled(flag(value))).toBe(false);
    },
  );

  it('preserves normal behaviour when the variable is absent', () => {
    expect(isAutomatedPaymobOutboundDisabled({} as NodeJS.ProcessEnv)).toBe(false);
  });
});
