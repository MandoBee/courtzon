import { test, expect } from '../../fixtures/auth.fixture';
import { test as mockTest, type Page } from '@playwright/test';
import { WalletPage } from '../../pages/WalletPage';

// CZ-033 Phase B safety: this suite is BLOCKED on Paymob Sandbox (C2 / CZ-E01 / P5-05).
// A group-level skip is required instead of an in-body `test.skip()`: the
// `authenticatedPlayer` fixture inserts a user, grants the player role, and performs a
// real login (server-side session write) BEFORE the test body runs. `test.describe.skip`
// prevents fixture setup, so no MySQL write and no login request can occur.
test.describe.skip('Wallet Top-Up', () => {

  test('wallet deposit intent succeeds, card top-up blocked by Paymob Sandbox key', async ({ authenticatedPlayer }) => {
    const { page } = authenticatedPlayer;
    const walletPage = new WalletPage(page);

    // The fresh-login splash is a full-screen overlay that swallows clicks and
    // redirects to /app on dismissal. It must finish BEFORE the deep link loads
    // (same guard as BookingPage.waitForLoginSplash).
    await page.waitForFunction(
      () => sessionStorage.getItem('cz_show_login_splash') !== '1',
      undefined,
      { timeout: 15_000 },
    );
    await page.locator('[role="dialog"]').waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
    await walletPage.goto();
    await page.waitForLoadState('networkidle');

    const initialBalance = await walletPage.getBalance();
    expect(typeof initialBalance).toBe('number');

    // The deposit form is already visible on /my/wallet; the heading is not a
    // button, and the submit button stays disabled until a method is chosen.
    await page.getByRole('button', { name: /Credit\/Debit Card/i }).first().click();
    await walletPage.enterTopUpAmount('100');

    // Wait for the request itself — `networkidle` can resolve before the React
    // mutation has dispatched its fetch, which raced the original assertion.
    const [depositResponse] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/wallets/deposit'), { timeout: 15_000 }),
      walletPage.submitTopUp(),
    ]);
    expect(depositResponse.status()).toBe(200);
    const deposit = await depositResponse.json();
    expect(deposit.paymentId).toBeTruthy();
    expect(deposit.clientSecret || deposit.paymentUrl).toBeTruthy();

    // C2 / CZ-E01 / P5-05: the Sandbox intention and client secret are created,
    // but no Paymob card-element request or iframe is ever observed in this
    // environment, so no charge / webhook / balance effect can be evidenced.
    // Report BLOCKED, never PASS. Re-enable after an accepted Test public key
    // and a reachable non-Live webhook endpoint are supplied by the owner.
    test.skip(true, 'Paymob Sandbox card element unavailable (CZ-E01/P5-05) — card top-up BLOCKED');
  });

});

// ─────────────────────────────────────────────────────────────────────────────
// CZ-033 E2-I — API-mocked Wallet UI test (no database, no backend, no Paymob).
//
// This test never uses the `authenticatedPlayer` fixture, never calls a login
// endpoint, and never touches `e2e/helpers/database.ts`. It renders the real
// frontend against mocked HTTP responses and a mocked WebSocket layer.
//
// The suite REMAINS SKIPPED until a separately approved verification phase.
// ─────────────────────────────────────────────────────────────────────────────
mockTest.describe('Wallet UI (API-mocked, isolated)', () => {
  // Service workers can bypass page.route(); block them for this suite.
  mockTest.use({ serviceWorkers: 'block' });

  const MOCK_BALANCE = 1250.5;

  // Shape mirrors `User` in frontend/src/store/auth.store.ts:10-45.
  const MOCK_USER = {
    id: 1,
    publicId: 'cz033-mock-user',
    fullName: 'CZ-033 Mock Player',
    email: 'cz033-mock@example.test',
    phoneNumber: '01000000000',
    fullPhone: '+201000000000',
    gender: 'male',
    birthDate: null,
    avatarUrl: null,
    languageId: 1,
    languageCode: 'en',
    timezone: 'Africa/Cairo',
    darkMode: 'light',
    isCoach: false,
    isSeller: false,
    mainSportId: null,
    mainLevelId: null,
    defaultCurrency: 'EGP',
    defaultCurrencySymbol: 'LE',
    roles: ['player'],
    permissions: [
      'player.wallet.view',
      'player.wallet.transactions',
      'financial.wallet.deposit',
      'financial.wallet.deposit.payment-method',
    ],
    organisations: [],
    hasSeenWelcome: true,
  };

  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });

  async function installWalletMocks(
    page: Page,
    baseURL: string,
    onDepositAttempt: () => void,
  ): Promise<void> {
    // Origin of the configured local application under test (from Playwright's
    // own `baseURL`), never hardcoded.
    const appOrigin = new URL(baseURL).origin;

    // 1) WebSocket: never connect to a real server (Socket.IO and Vite HMR).
    await page.routeWebSocket('**', (ws) => {
      ws.onMessage(() => {
        /* swallow client frames; no server connection is established */
      });
    });

    // 2) Fail-closed fallback, registered first so the specific routes below win:
    //    only static app assets served by the configured local origin are allowed
    //    through; every other origin and every non-static resource type
    //    (XHR/fetch/ping/other) is aborted before reaching any service.
    await page.route('**/*', async (route) => {
      const type = route.request().resourceType();
      const allowed = ['document', 'script', 'stylesheet', 'image', 'font', 'manifest'];
      const sameOrigin = new URL(route.request().url()).origin === appOrigin;
      if (sameOrigin && allowed.includes(type)) {
        await route.continue();
        return;
      }
      await route.abort('blockedbyclient');
    });

    // 3) Bootstrap endpoints required before the wallet route renders.
    await page.route('**/auth/refresh', (route) => route.fulfill(json({ success: true })));
    await page.route('**/auth/me', (route) => route.fulfill(json({ user: MOCK_USER })));
    await page.route('**/my/scopes', (route) => route.fulfill(json([])));
    await page.route('**/public/feature-flags', (route) => route.fulfill(json({})));
    await page.route('**/public/app-settings', (route) => route.fulfill(json({ data: {} })));
    await page.route('**/public/theme', (route) => route.fulfill(json({})));
    await page.route('**/appearance/theme', (route) => route.fulfill(json({ theme: {} })));
    await page.route('**/public/geo/currency', (route) =>
      route.fulfill(json({ data: { countryCode: 'EG', currencyCode: 'EGP', currencySymbol: 'LE' } })),
    );
    await page.route('**/public/countries', (route) => route.fulfill(json({ data: [] })));
    await page.route('**/public/currency-symbols', (route) => route.fulfill(json({ data: [] })));
    await page.route('**/notifications/unread-count', (route) => route.fulfill(json({ count: 0 })));
    // GET /notifications?page=..&limit=.. — consumers read `data` (array) and
    // `total` (number): NotificationBell.tsx:49 (`recentData?.data`) and
    // NotificationsPage.tsx:52-56 (`lastPage?.total`).
    await page.route(
      (url) => url.pathname === '/notifications',
      (route) => route.fulfill(json({ data: [], total: 0 })),
    );

    // 4) Wallet endpoints — shapes derived from the frontend implementation:
    //    WalletPage.tsx:21-27,69-85 and `PaymentMethodOption`.
    await page.route('**/wallets/me', (route) =>
      route.fulfill(json({ balance: MOCK_BALANCE, currencyCode: 'EGP' })),
    );
    await page.route('**/wallets/transactions**', (route) =>
      route.fulfill(json({ data: [], total: 0 })),
    );
    await page.route('**/public/payment-methods**', (route) =>
      route.fulfill(
        json({
          data: [
            {
              id: 3,
              slug: 'card',
              name: 'Credit/Debit Card',
              icon: 'card',
              description: 'Pay securely using Visa, Mastercard, or Mada',
            },
          ],
        }),
      ),
    );

    // 5) Deposits are forbidden in this test. Record and abort any attempt.
    await page.route('**/wallets/deposit**', async (route) => {
      onDepositAttempt();
      await route.abort('blockedbyclient');
    });
  }

  mockTest('renders balance and card selector from mocked APIs only', async ({ page }) => {
    let depositAttempts = 0;

    // The application origin comes from Playwright's configured `baseURL`;
    // the test fails closed rather than guessing a port.
    const configuredBaseURL = mockTest.info().project.use.baseURL;
    if (typeof configuredBaseURL !== 'string' || configuredBaseURL.length === 0) {
      throw new Error('CZ-033 E2-I requires an explicit Playwright baseURL for origin isolation.');
    }

    // Force a deterministic English locale before the app boots.
    await page.addInitScript(() => {
      try {
        localStorage.setItem('locale', 'en');
      } catch {
        /* storage unavailable */
      }
    });

    await installWalletMocks(page, configuredBaseURL, () => {
      depositAttempts += 1;
    });

    await page.goto('/my/wallet');

    // Wallet page loads and renders the mocked balance ("LE 1,250.50").
    await expect(page.getByText('Available Balance')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/1[.,]250[.,]50/)).toBeVisible();

    // Payment method selector: the card method from the mocked API payload.
    const cardMethod = page.getByRole('button', { name: /Credit\/Debit Card/i }).first();
    await expect(cardMethod).toBeVisible();

    // Amount input accepts 100.
    const amountInput = page.locator('input[name="amount"]');
    await expect(amountInput).toBeVisible();
    await amountInput.fill('100');
    await expect(amountInput).toHaveValue('100');

    // Deposit button becomes enabled once a method and a valid amount exist.
    const depositButton = page.getByRole('button', { name: /^Deposit$/ });
    await expect(depositButton).toBeDisabled();
    await cardMethod.click();
    await expect(depositButton).toBeEnabled();

    // No deposit request may be issued by this test.
    expect(depositAttempts).toBe(0);
  });
});
