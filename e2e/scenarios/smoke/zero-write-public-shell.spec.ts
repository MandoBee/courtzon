/**
 * CZ-033 Phase 2B - first zero-write public-shell E2E spec.
 *
 * This is the first spec wired to `e2e/fixtures/e2e-policy.fixture.ts`, which
 * enforces the local STRICT ZERO-DB-WRITES policy:
 *   - no real backend request (every request must be explicitly mocked);
 *   - no real login / refresh / logout against the API;
 *   - no WebSocket connection;
 *   - service workers blocked;
 *   - unregistered requests abort the test.
 *
 * Scope of this test: the unauthenticated public shell on `/` only. It proves
 * that the SPA boots, the public landing layout renders, and the mocked CMS
 * page is consumed. It does NOT validate backend behaviour, real authorization,
 * or any authenticated surface.
 *
 * Environment prerequisite: the built frontend served at the configured
 * Playwright `baseURL` (the repository uses http://localhost:5173). The policy
 * fixture only serves same-origin static assets with hashed build extensions;
 * a raw Vite dev server (module paths such as `/src/main.tsx`) is intentionally
 * out of scope and would fail closed.
 *
 * Every mocked response shape below is derived from the frontend source:
 *   - POST /auth/refresh          -> auth.store checkAuth swallows a 401
 *   - GET  /auth/me               -> authApi.me; "Returns { user: null } when
 *                                    logged out (200, not 401)" (services/api.ts)
 *   - GET  /public/app-settings   -> `res.data?.data ?? {}` (app-settings.store)
 *   - GET  /public/theme          -> `normalizeThemePayload({})` is valid
 *   - GET  /public/feature-flags  -> `set({ flags: data || {} })`
 *   - GET  /public/geo/currency   -> `res.data.data` DetectedCurrencyPayload
 *   - GET  /public/countries      -> `data.data` array
 *   - GET  /public/currency-symbols -> `data.data` array
 *   - GET  /public/translations/en -> `res.data?.data` record
 *   - GET  /public/languages      -> `r.data.data` array (LanguageSwitcher)
 *   - GET  /public/published-pages -> `data?.data || []` (LandingLayout)
 *   - GET  /public/pages/home     -> Page { title, slug?, blocks } (LandingPage)
 */
import { test, expect } from '../../fixtures/e2e-policy.fixture';

test('public shell renders the landing route with explicit startup mocks', async ({ page, policy }) => {
  policy.mock(
    // Unauthenticated visitor bootstrap. The refresh 401 is swallowed by
    // checkAuth; /auth/me returns the documented logged-out shape.
    {
      method: 'POST',
      path: '/auth/refresh',
      response: { status: 401, body: { error: 'INVALID_REFRESH_TOKEN' } },
    },
    {
      method: 'GET',
      path: '/auth/me',
      response: { status: 200, body: { user: null } },
    },

    // Branding / settings / feature flags / currency / translation bootstrap.
    { method: 'GET', path: '/public/theme', response: { status: 200, body: {} } },
    { method: 'GET', path: '/public/app-settings', response: { status: 200, body: { data: {} } } },
    { method: 'GET', path: '/public/feature-flags', response: { status: 200, body: {} } },
    {
      method: 'GET',
      path: '/public/geo/currency',
      response: {
        status: 200,
        body: { data: { countryCode: 'EG', currencyCode: 'EGP', currencySymbol: 'LE' } },
      },
    },
    { method: 'GET', path: '/public/countries', response: { status: 200, body: { data: [] } } },
    { method: 'GET', path: '/public/currency-symbols', response: { status: 200, body: { data: [] } } },
    { method: 'GET', path: '/public/translations/en', response: { status: 200, body: { data: {} } } },

    // Landing layout + CMS page.
    { method: 'GET', path: '/public/languages', response: { status: 200, body: { data: [] } } },
    { method: 'GET', path: '/public/published-pages', response: { status: 200, body: { data: [] } } },
    {
      method: 'GET',
      path: '/public/pages/home',
      response: { status: 200, body: { title: 'Home', slug: 'home', blocks: [] } },
    },

    // Web app manifest injected by the production build (vite-plugin-pwa).
    // Chromium requests it as a fetch; serve the minimal valid manifest so no
    // unregistered request can abort the test.
    {
      method: 'GET',
      path: '/manifest.webmanifest',
      response: {
        status: 200,
        contentType: 'application/manifest+json',
        body: {
          name: 'CourtZon - Sports Facility Booking',
          short_name: 'CourtZon',
          start_url: '/',
          display: 'standalone',
          icons: [],
        },
      },
    },

    // Chromium may request the implicit default favicon even when a <link
    // rel="icon"> is present. Serve it explicitly so no unregistered request
    // can abort the test (the policy logs every unregistered request).
    { method: 'GET', path: '/favicon.ico', response: { status: 204 } },
  );

  await page.goto('/');

  // The SPA mounted into the index.html root container.
  await expect(page.locator('#root')).toBeVisible();

  // Public landing header (LandingLayout) with its sign-in link. The desktop
  // viewport comes from the project configuration (Desktop Chrome).
  await expect(page.locator('header')).toBeVisible();
  await expect(page.locator('header a[href="/login"]')).toBeVisible();

  // The mocked CMS page was consumed: LandingPage renders its container and the
  // empty-content state for a page with zero blocks.
  await expect(page.locator('.cz-landing--home')).toBeVisible();
  await expect(page.getByText('No content yet.')).toBeVisible();
});
