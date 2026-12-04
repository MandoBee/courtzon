import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { assertSessionWriteAllowed } from '../helpers/session-gate';

export class LoginPage {
  constructor(public readonly page: Page) {}

  async goto(): Promise<void> {
    await this.page.goto('/login');
    await this.page.waitForLoadState('networkidle');
  }

  async login(phone: string, password: string): Promise<void> {
    // B-02: login creates a server-side session. Gate it before touching the UI.
    assertSessionWriteAllowed('login');
    const phoneInput = this.page.locator('[data-testid="login-phone"] input, input[name="phoneNumber"], input[type="tel"]').first();
    await phoneInput.fill(phone);

    const passwordInput = this.page.locator('[data-testid="login-password"], input[name="password"], input[type="password"]').first();
    await passwordInput.fill(password);

    const submitBtn = this.page.locator('[data-testid="login-submit"], button[type="submit"]').first();
    await submitBtn.click();
  }

  async waitForLoginSuccess(): Promise<void> {
    await this.page.waitForURL(/\/app/, { timeout: 15_000 });
    await this.page.waitForLoadState('networkidle');
  }

  async logout(): Promise<void> {
    // B-02: logout revokes sessions (a write). Gate it before clicking.
    assertSessionWriteAllowed('logout');
    const logoutBtn = this.page.locator(
      '[data-testid="logout-button"], button[aria-label="Logout"], button:has-text("Logout")',
    ).first();
    await logoutBtn.click();
    await this.page.waitForURL(/\/login|\//, { timeout: 10_000 });
  }
}
