import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

export class WalletPage {
  constructor(public readonly page: Page) {}

  async goto(): Promise<void> {
    // The wallet is its own consumer route; /profile only carries a link to it.
    await this.page.goto('/my/wallet');
    await this.page.waitForLoadState('networkidle');
  }

  async getBalance(): Promise<number> {
    // WalletPage.tsx:138-141 renders the balance as the sibling paragraph of
    // the "Available Balance" label; there is no data-testid on the card.
    const text = await this.page.locator('body').innerText();
    const match = text.match(/Available Balance\s+([^\n]*)/i);
    const amount = match?.[1]?.match(/[\d,.]+/)?.[0];
    return amount ? Number(amount.replace(/,/g, '')) : 0;
  }

  async clickTopUp(): Promise<void> {
    const topUpBtn = this.page.locator(
      '[data-testid="wallet-topup"], button:has-text("Deposit"), button:has-text("Top Up")',
    ).first();
    await topUpBtn.click();
  }

  async enterTopUpAmount(amount: string): Promise<void> {
    const amountInput = this.page.locator(
      '[data-testid="topup-amount"] input, input[name="amount"], input[type="number"]',
    ).first();
    await amountInput.fill(amount);
  }

  async submitTopUp(): Promise<void> {
    const submitBtn = this.page.locator(
      '[data-testid="topup-submit"], button[type="submit"]:has-text("Deposit"), button:has-text("Deposit")',
    ).first();
    await submitBtn.click();
  }
}
