/**
 * e2e/fixtures/e2e-policy.fixture.ts
 *
 * LOCAL E2E POLICY: STRICT ZERO-DB-WRITES.
 *
 * This fixture makes a local Playwright test impossible to run against the real
 * backend by default. It installs an explicit, typed mock registry on the
 * browser context and fails closed on every request that was not registered:
 *
 *   - No request is ever forwarded with `route.continue()`.
 *   - No request ever reaches the backend API (no proxy, no fallback).
 *   - Authentication endpoints (`/auth/login`, `/auth/refresh`, `/auth/logout`,
 *     `/auth/me`, ...) must be registered explicitly or they are blocked.
 *   - Every unexpected WebSocket (including Socket.IO) is blocked and reported.
 *   - Service workers are blocked at the browser-context level, because they
 *     bypass `page.route`.
 *
 * The fixture is intentionally standalone: it has no imports besides
 * `@playwright/test`, and it never reads environment variables, credentials,
 * `.env` files, `monitoring/secrets/`, MySQL, Redis, or any backend helper.
 * There is no switch (environment variable or otherwise) that can disable it.
 *
 * STATIC ASSETS
 * -------------
 * A browser needs the application shell (HTML/JS/CSS/images/fonts) to boot.
 * Only a narrowly defined same-origin static-resource policy is allowed, and it
 * is served through `route.fetch()` against the configured `baseURL` origin
 * (the frontend), never the backend:
 *
 *   - resource type must be one of script/stylesheet/image/font/manifest/media;
 *   - the path must end with a known static file extension;
 *   - the path must not be under an API prefix;
 *   - the origin must match `baseURL`.
 *
 * Documents (`text/html` navigations) are NOT allowed by default. A test must
 * explicitly authorise each client-side route it navigates to, using
 * `policy.allowDocument('/app')`. Only `/` and `/index.html` are allowed
 * implicitly.
 *
 * Document authorisation is deliberately narrow: ANY path that is classified as
 * a backend prefix (see `BACKEND_PREFIXES`) is rejected even when a test calls
 * `allowDocument()` directly. A backend route can therefore never be fetched as
 * HTML through the frontend origin.
 *
 * LOCAL-ONLY BASE URL
 * -------------------
 * The fixture refuses to run unless `baseURL` is an explicit loopback origin:
 * `http(s)://localhost`, `http(s)://127.0.0.1`, or `http(s)://[::1]`. The
 * repository's Playwright configurations use exactly `http://localhost:5173`
 * (main/d2) and `http://127.0.0.1:5173` (CI smoke). Public hostnames, public IP
 * addresses, embedded credentials, and any unclassifiable origin are rejected.
 *
 * WEBSOCKETS
 * ----------
 * `context.routeWebSocket('**')` intercepts every WebSocket. No real Socket.IO
 * connection can be established from this context:
 *
 *   - `/socket.io/*` (and any non-declared path) is closed with code 1008 and
 *     recorded as a violation;
 *   - a test may opt in to a fake socket via `policy.mockWebSocket(path, handler)`.
 *     The handler receives a restricted `FakeWebSocket` (receive client text,
 *     send a text frame, close). The raw Playwright `WebSocketRoute` is never
 *     exposed, so `connectToServer()` cannot be reached and no upstream
 *     connection can be created;
 *   - the Vite dev-server HMR socket on the same origin at path `/` is swallowed
 *     (it is local tooling, not backend data).
 *
 * ORIGIN ISOLATION
 * ---------------
 * Every HTTP request is origin-checked immediately after URL parsing. A request
 * whose origin is not exactly the validated local `baseURL` origin is aborted
 * BEFORE the mock registry is consulted, so an external origin can never match
 * a same-origin mock. Only local requests reach static/document handling.
 *
 * WebSockets use a dedicated comparison: `ws:` is normalized to `http:` and
 * `wss:` to `https:` before comparing against the same validated origin. The
 * hostname and port are matched exactly (no suffix/wildcard/port rules), and any
 * other protocol is rejected. The HTTP comparison above is unchanged.
 *
 * FAILURE BEHAVIOUR
 * -----------------
 * A blocked request is aborted immediately and recorded. The fixture asserts at
 * teardown that no violations were recorded, so an unregistered request fails
 * the test with the method and the URL origin+path (never headers, cookies,
 * tokens, query strings, or bodies).
 *
 * EXPLICIT LIMITATIONS - WHAT THIS FIXTURE DOES NOT COVER
 * ------------------------------------------------------
 *  1. `APIRequestContext` (`request.newContext(...)`, `page.request`,
 *     `context.request`) is NOT intercepted by `context.route`. A test that
 *     creates its own request context can still reach the backend. Those spec
 *     files must not import this fixture until a separate wrapper phase exists.
 *  2. Node.js global `fetch(...)` (used by `e2e/helpers/api.ts`) is NOT
 *     intercepted. Same restriction as above.
 *  3. Direct database drivers (`mysql2`) loaded by test code are NOT blocked
 *     here. That remains the responsibility of `e2e/helpers/cleanup-guard.ts`
 *     and `e2e/helpers/database.ts`, which are unchanged.
 *  4. Only pages created inside the fixture-owned browser context are covered.
 *     Tests that call `browser.newContext()` themselves bypass this policy.
 *  5. Web Workers / Shared Workers created by the page: service workers are
 *     blocked; other worker request interception is not guaranteed by Playwright
 *     and is treated as out of scope.
 *  6. `route.fetch()` is used for allowed documents/static assets only, against
 *     the `baseURL` origin, with redirects disabled. Backend prefixes are never
 *     document-authorisable, so SPA routes that share a backend prefix (for
 *     example `/my/wallet`, `/admin/...`, `/org/...`) cannot be loaded as a
 *     document. Navigate through a non-backend document route and continue with
 *     client-side navigation instead.
 *  7. Responses are declared by the test. This fixture does not validate that a
 *     mocked response matches the real production contract.
 *  8. The fixture owns its browser context (to force service-worker blocking),
 *     so project `use` options outside the curated list in `pickContextOptions`
 *     are not applied - notably `storageState`, `trace`, `video`, and
 *     `screenshot`. This is a tooling limitation, not a security one; storage
 *     state is deliberately NOT accepted (it would restore a real session).
 *  9. The fake WebSocket surface is text-only: page frames that arrive as binary
 *     are decoded to UTF-8, and the fake server can only send strings. This is
 *     sufficient for Socket.IO JSON events and avoids exposing the raw route.
 *
 * Current consumer: `e2e/scenarios/smoke/zero-write-public-shell.spec.ts`.
 * This remains a policy helper for explicitly opted-in specs, not a sandbox
 * against malicious test code (see limitations above).
 */

import { test as base, expect } from '@playwright/test';
import type {
  BrowserContextOptions,
  Route,
  WebSocketRoute,
} from '@playwright/test';

/** HTTP methods that may be registered explicitly. */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

/** A single mocked HTTP response. */
export interface MockResponse {
  /** HTTP status code to fulfil. */
  readonly status: number;
  /** Body: objects are JSON-encoded; strings are sent verbatim. */
  readonly body?: unknown;
  /** Defaults to `application/json`. */
  readonly contentType?: string;
  /** Additional response headers. Never used for logging. */
  readonly headers?: Readonly<Record<string, string>>;
}

/** A response may depend on the request URL (path/query safe usage only). */
export type MockResponder = MockResponse | ((url: URL) => MockResponse);

/** One explicit mock registration: exact method + exact pathname. */
export interface MockRoute {
  readonly method: HttpMethod;
  /** Exact pathname, e.g. `/wallets/me`. Wildcards are rejected. */
  readonly path: string;
  readonly response: MockResponder;
}

/**
 * Narrow, project-owned fake WebSocket surface exposed to mock handlers.
 *
 * The raw Playwright `WebSocketRoute` is NEVER exposed, so a handler cannot call
 * `connectToServer()` or forward frames to a real upstream server. The adapter
 * is a frozen object whose methods close over the route; the route itself is not
 * reachable through any property.
 *
 * Text frames only: binary frames from the page are decoded as UTF-8, and the
 * fake server sends strings. This is sufficient for Socket.IO JSON events.
 */
export interface FakeWebSocket {
  /** Exact pathname of the intercepted connection (never includes a query). */
  readonly path: string;
  /** Receive messages sent by the page. */
  onClientMessage(handler: (message: string) => void): void;
  /** Send a text message from the fake server to the page. */
  send(message: string): void;
  /** Close the fake connection. */
  close(options?: { code?: number; reason?: string }): void;
}

/** Handler for an explicitly mocked WebSocket. Receives only `FakeWebSocket`. */
export type MockWebSocketHandler = (socket: FakeWebSocket) => void;

/** Public controller exposed to tests through the `policy` fixture. */
export interface ZeroWritePolicy {
  /** Register one or more exact HTTP mocks. */
  mock(...routes: readonly MockRoute[]): void;
  /** Authorise one exact SPA document path (client-side route only). */
  allowDocument(path: string): void;
  /** Authorise one exact WebSocket path with a fake handler. */
  mockWebSocket(path: string, handler: MockWebSocketHandler): void;
}

const STATIC_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.css',
  '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.avif', '.ico',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.webmanifest',
]);

const STATIC_RESOURCE_TYPES = new Set([
  'script', 'stylesheet', 'image', 'font', 'manifest', 'media',
]);

/**
 * API prefixes that must never be served by the static/document path.
 * Mirrors the local frontend proxy configuration (vite.config.ts / nginx).
 */
const BACKEND_PREFIXES = [
  '/api', '/auth', '/socket.io', '/metrics', '/upload', '/uploads', '/admin',
  '/organisations', '/organisation-types', '/branches', '/resources',
  '/resource-types', '/sports', '/amenities', '/banks', '/bank-branches',
  '/subscription-plans', '/subscription-features', '/bookings',
  '/booking-intents', '/booking-invitations', '/marketplace', '/wallets',
  '/payments', '/settlements', '/refunds', '/rbac', '/roles', '/permissions',
  '/permission-modules', '/feature-flags', '/user-roles', '/users', '/my',
  '/me', '/settings', '/countries', '/provinces', '/cities', '/currencies',
  '/languages', '/translations', '/player-levels', '/ads', '/activities',
  '/community', '/cms', '/coaches', '/public', '/health', '/sidebar',
  '/ui-permissions', '/notifications', '/notification-preferences',
  '/cancellation-policies', '/matches', '/academies', '/academy',
  '/tournaments', '/sessions', '/org', '/design-tokens', '/reports',
  '/scheduling', '/players', '/withdrawals', '/bi', '/unified-settlements',
  '/coach-sessions', '/pricing', '/referee', '/appearance', '/coach',
  '/membership', '/sports-engine', '/sport-formats', '/bracket-types',
  '/messages', '/transactions',
] as const;

/** Paths implicitly allowed as SPA documents. */
const DEFAULT_DOCUMENT_PATHS = new Set(['/', '/index.html']);

/**
 * Loopback hostnames accepted in `baseURL`.
 * Verified against the repository Playwright configuration:
 *   - e2e/playwright.config.ts            -> http://localhost:5173
 *   - e2e/playwright.ci-smoke.config.ts   -> http://127.0.0.1:5173
 * No custom local hostname exists in the repository configuration.
 */
const LOCAL_BASE_URL_HOSTNAMES: ReadonlySet<string> = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
]);

function stripQuery(url: URL): string {
  return `${url.origin}${url.pathname}`;
}

/**
 * Normalize a WebSocket URL to the HTTP(S) origin it corresponds to.
 *
 * WebSocket URLs use `ws:`/`wss:` while the page `baseURL` uses `http:`/`https:`,
 * so a direct `url.origin` comparison would always fail for legitimate local
 * sockets. Only the scheme is mapped; the hostname and port are taken verbatim
 * from the URL (`url.host`), which preserves exact host/port matching and
 * forbids suffix, wildcard, or port substitution.
 *
 * Returns `null` for any protocol that is not `ws:` or `wss:` (fail closed).
 */
function normalizeWebSocketOrigin(url: URL): string | null {
  if (url.protocol === 'ws:') return `http://${url.host}`;
  if (url.protocol === 'wss:') return `https://${url.host}`;
  return null;
}

function isUnderPrefix(pathname: string, prefix: string): boolean {
  // The local proxy configuration (vite.config.ts / nginx) matches prefixes
  // literally, not per path segment: "/my" also covers "/myevil". Mirror that
  // exact behaviour here. Over-blocking is intentional and fail-closed.
  return pathname.startsWith(prefix);
}

function isBackendPath(pathname: string): boolean {
  return BACKEND_PREFIXES.some((prefix) => isUnderPrefix(pathname, prefix));
}

function extensionOf(pathname: string): string {
  const dot = pathname.lastIndexOf('.');
  if (dot < 0) return '';
  const slash = pathname.lastIndexOf('/');
  if (dot < slash) return '';
  return pathname.slice(dot).toLowerCase();
}

/** Reject wildcards and query strings: every registration must be literal. */
function assertLiteralPath(path: string, kind: string): string {
  if (typeof path !== 'string' || path.length === 0) {
    throw new Error(`[zero-write-policy] ${kind} path must be a non-empty string.`);
  }
  if (!path.startsWith('/')) {
    throw new Error(`[zero-write-policy] ${kind} path must start with "/": ${path}`);
  }
  if (/[*?#]/.test(path)) {
    throw new Error(`[zero-write-policy] ${kind} path must be literal (no wildcards or query): ${path}`);
  }
  return path;
}

/**
 * Fail closed unless `baseURL` is an explicit loopback origin.
 * Returns the parsed origin without scheme/credentials ambiguity.
 */
function assertLocalBaseUrl(baseURL: string): string {
  let parsed: URL;
  try {
    parsed = new URL(baseURL);
  } catch {
    throw new Error('[zero-write-policy] baseURL must be a valid absolute URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('[zero-write-policy] baseURL must use http or https.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('[zero-write-policy] baseURL must not embed credentials.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!LOCAL_BASE_URL_HOSTNAMES.has(hostname)) {
    throw new Error(
      `[zero-write-policy] baseURL host "${hostname}" is not an approved local loopback host. ` +
        'Allowed hosts: localhost, 127.0.0.1, ::1.',
    );
  }

  return parsed.origin;
}

class ZeroWritePolicyController implements ZeroWritePolicy {
  private readonly httpMocks = new Map<string, MockResponder>();
  private readonly wsMocks = new Map<string, MockWebSocketHandler>();
  private readonly allowedDocuments = new Set<string>(DEFAULT_DOCUMENT_PATHS);
  private readonly violations: string[] = [];
  private readonly origin: string;

  constructor(baseURL: string) {
    this.origin = assertLocalBaseUrl(baseURL);
  }

  mock(...routes: readonly MockRoute[]): void {
    for (const route of routes) {
      const method = String(route.method).toUpperCase() as HttpMethod;
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(method)) {
        throw new Error(`[zero-write-policy] Unsupported mock method: ${String(route.method)}`);
      }
      const path = assertLiteralPath(route.path, 'HTTP mock');
      const key = `${method} ${path}`;
      if (this.httpMocks.has(key)) {
        throw new Error(`[zero-write-policy] Duplicate mock registration: ${key}`);
      }
      this.httpMocks.set(key, route.response);
    }
  }

  allowDocument(path: string): void {
    const literal = assertLiteralPath(path, 'Document');
    if (isBackendPath(literal)) {
      throw new Error(
        `[zero-write-policy] "${literal}" is a backend path and can never be authorised as a document.`,
      );
    }
    this.allowedDocuments.add(literal);
  }

  mockWebSocket(path: string, handler: MockWebSocketHandler): void {
    const literal = assertLiteralPath(path, 'WebSocket mock');
    if (typeof handler !== 'function') {
      throw new Error('[zero-write-policy] WebSocket mock handler must be a function.');
    }
    if (this.wsMocks.has(literal)) {
      throw new Error(`[zero-write-policy] Duplicate WebSocket mock registration: ${literal}`);
    }
    this.wsMocks.set(literal, handler);
  }

  /** Registered by the fixture; `route` is never forwarded with `continue()`. */
  async handleHttp(route: Route): Promise<void> {
    const request = route.request();
    const method = request.method().toUpperCase() as HttpMethod;
    let url: URL;
    try {
      url = new URL(request.url());
    } catch {
      this.recordViolation(`BLOCKED ${method} <invalid-url> - unparseable request URL`);
      await route.abort('blockedbyclient');
      return;
    }

    // External origins are rejected BEFORE the mock registry is consulted, so a
    // cross-origin request can never reuse a same-origin registered mock.
    if (!this.isSameOrigin(url)) {
      this.recordViolation(
        `BLOCKED ${method} ${stripQuery(url)} - external origin rejected before mock lookup`,
      );
      await this.safeAbort(route);
      return;
    }

    const responder = this.httpMocks.get(`${method} ${url.pathname}`);
    if (responder) {
      try {
        await this.fulfill(route, responder, url);
      } catch (error) {
        this.recordViolation(
          `BLOCKED ${method} ${stripQuery(url)} - mocked response failed: ${this.safeMessage(error)}`,
        );
        await this.safeAbort(route);
      }
      return;
    }

    if (this.isStaticAsset(request.resourceType(), url.pathname)) {
      await this.serveLocalAsset(route, method, url, 'static asset');
      return;
    }

    // Origin was already validated above; only local documents reach this point.
    if (method === 'GET' && this.isAllowedDocument(request.resourceType(), request.headers()['accept'], url.pathname)) {
      await this.serveLocalAsset(route, method, url, 'document');
      return;
    }

    this.recordViolation(
      `BLOCKED ${method} ${stripQuery(url)} - no explicit mock registered (kind=${request.resourceType()})`,
    );
    await this.safeAbort(route);
  }

  /** Registered by the fixture; never opens a real Socket.IO connection. */
  handleWebSocket(socket: WebSocketRoute): void {
    let url: URL;
    try {
      url = new URL(socket.url());
    } catch {
      this.recordViolation('BLOCKED WebSocket <invalid-url> - unparseable URL');
      this.safeClose(socket);
      return;
    }

    // External origins are rejected BEFORE the WebSocket mock registry is
    // consulted, so a cross-origin socket can never reuse a same-origin mock.
    // The comparison normalizes `ws:`/`wss:` to `http:`/`https:` first.
    if (!this.isSameWebSocketOrigin(url)) {
      this.recordViolation(
        `BLOCKED WebSocket ${stripQuery(url)} - external origin rejected before mock lookup`,
      );
      this.safeClose(socket);
      return;
    }

    const handler = this.wsMocks.get(url.pathname);
    if (handler) {
      try {
        handler(createFakeWebSocket(socket, url.pathname));
      } catch (error) {
        this.recordViolation(
          `BLOCKED WebSocket ${stripQuery(url)} - mock handler failed: ${this.safeMessage(error)}`,
        );
        this.safeClose(socket);
      }
      return;
    }

    // Vite dev-server HMR: local tooling on the frontend origin, no backend data.
    if (this.isSameWebSocketOrigin(url) && url.pathname === '/') {
      socket.onMessage(() => {
        /* swallow client frames; no server connection exists */
      });
      return;
    }

    this.recordViolation(`BLOCKED WebSocket ${stripQuery(url)} - no explicit WebSocket mock registered`);
    this.safeClose(socket);
  }

  /** Called by fixture teardown; a recorded violation fails the test. */
  assertNoViolations(): void {
    expect(
      this.violations,
      `[zero-write-policy] ${this.violations.length} blocked request(s). ` +
        'Register an explicit mock (or allowDocument) for each local E2E request.',
    ).toEqual([]);
  }

  private recordViolation(message: string): void {
    this.violations.push(message);
  }

  private isSameOrigin(url: URL): boolean {
    return url.origin === this.origin;
  }

  /**
   * WebSocket-specific origin check. The HTTP(S) `isSameOrigin()` above is used
   * only for page/API requests and is intentionally unchanged.
   */
  private isSameWebSocketOrigin(url: URL): boolean {
    const normalized = normalizeWebSocketOrigin(url);
    return normalized !== null && normalized === this.origin;
  }

  private isStaticAsset(resourceType: string, pathname: string): boolean {
    if (!STATIC_RESOURCE_TYPES.has(resourceType)) return false;
    if (isBackendPath(pathname)) return false;
    return STATIC_EXTENSIONS.has(extensionOf(pathname));
  }

  private isAllowedDocument(resourceType: string, accept: string | undefined, pathname: string): boolean {
    if (resourceType !== 'document') return false;
    if (typeof accept !== 'string' || !accept.toLowerCase().includes('text/html')) return false;
    // Backend prefixes can never be served as an HTML document, even if a test
    // authorised the literal path earlier.
    if (isBackendPath(pathname)) return false;
    return this.allowedDocuments.has(pathname);
  }

  private async serveLocalAsset(
    route: Route,
    method: string,
    url: URL,
    kind: 'static asset' | 'document',
  ): Promise<void> {
    try {
      // Redirects are disabled so a 3xx cannot silently move the request to a
      // path that was not explicitly authorised. The browser will re-request
      // the redirect target, which is then evaluated by this same policy.
      const response = await route.fetch({ maxRedirects: 0 });
      await route.fulfill({ response });
    } catch (error) {
      this.recordViolation(
        `BLOCKED ${method} ${stripQuery(url)} - local ${kind} fetch failed: ${this.safeMessage(error)}`,
      );
      await this.safeAbort(route);
    }
  }

  private async fulfill(route: Route, responder: MockResponder, url: URL): Promise<void> {
    const mock = typeof responder === 'function' ? responder(url) : responder;
    if (!mock || typeof mock.status !== 'number') {
      throw new Error('mock response is missing a numeric status');
    }
    const status = mock.status;
    const contentType = mock.contentType ?? 'application/json';
    const headers = mock.headers ? { ...mock.headers } : undefined;

    if (status === 204 || status === 304) {
      await route.fulfill({ status, contentType, headers });
      return;
    }

    const body =
      mock.body === undefined
        ? ''
        : typeof mock.body === 'string'
          ? mock.body
          : JSON.stringify(mock.body);

    await route.fulfill({ status, contentType, headers, body });
  }

  private async safeAbort(route: Route): Promise<void> {
    try {
      await route.abort('blockedbyclient');
    } catch {
      /* the request may already be gone */
    }
  }

  private safeClose(socket: WebSocketRoute): void {
    try {
      socket.close({ code: 1008, reason: 'blocked by local E2E zero-write policy' });
    } catch {
      /* the socket may already be closed */
    }
  }

  private safeMessage(error: unknown): string {
    // Never surface raw exception messages: transport errors can contain URLs,
    // query strings, headers, or other sensitive details. Classify only.
    return classifyFailure(error);
  }
}

/**
 * Fixed, non-sensitive failure categories. Raw `error.message` is never used
 * because network/WebSocket failures may embed request URLs, headers, or tokens.
 */
function classifyFailure(error: unknown): string {
  if (error instanceof Error) {
    const name = error.name;
    if (name === 'TimeoutError') return 'timeout';
    if (name === 'TypeError') return 'invalid-argument';
    if (name === 'SyntaxError') return 'invalid-response';
    return 'transport-error';
  }
  return 'unknown-error';
}

/**
 * Adapt Playwright's `WebSocketRoute` to the restricted `FakeWebSocket` surface.
 *
 * Safety:
 *   - the route is captured in this closure and is not stored on the returned
 *     object, so it cannot be reached through property enumeration;
 *   - `connectToServer()` is never called, so no upstream connection exists;
 *   - `send()` only writes to the page-side fake socket;
 *   - the object is frozen.
 */
function createFakeWebSocket(route: WebSocketRoute, pathname: string): FakeWebSocket {
  const fake: FakeWebSocket = {
    path: pathname,
    onClientMessage(handler: (message: string) => void): void {
      route.onMessage((message) => {
        handler(typeof message === 'string' ? message : message.toString());
      });
    },
    send(message: string): void {
      route.send(message);
    },
    close(options?: { code?: number; reason?: string }): void {
      route.close(options);
    },
  };
  return Object.freeze(fake);
}

/**
 * Context options copied from the project `use` block. The context fixture is
 * overridden (to force `serviceWorkers: 'block'`), so the curated options below
 * are re-applied explicitly. Non-context options (trace/video/reporters) are
 * intentionally NOT copied.
 */
function pickContextOptions(options: Record<string, unknown>): BrowserContextOptions {
  const contextOptions: BrowserContextOptions = {};
  const keys = [
    'viewport',
    'screen',
    'deviceScaleFactor',
    'isMobile',
    'hasTouch',
    'userAgent',
    'locale',
    'timezoneId',
    'colorScheme',
    'reducedMotion',
    'forcedColors',
    'contrast',
    'javaScriptEnabled',
    'acceptDownloads',
    'offline',
  ] as const;

  const picked: Record<string, unknown> = {};
  for (const key of keys) {
    if (options[key] !== undefined) {
      picked[key] = options[key];
    }
  }
  return Object.assign(contextOptions, picked);
}

interface PolicyFixtures {
  /** Auto-installed policy. Tests request it only to register mocks. */
  policy: ZeroWritePolicy;
}

/**
 * Zero-write Playwright test.
 *
 * Usage (future phase, after separate authorisation):
 *
 *   import { test, expect } from '../../fixtures/e2e-policy.fixture';
 *
 *   test('wallet renders a mocked balance', async ({ page, policy }) => {
 *     // Backend-prefixed routes (/my/wallet) can never be authorised as
 *     // documents; open a non-backend document route and navigate in-app.
 *     policy.allowDocument('/app');
 *     policy.mock(
 *       { method: 'GET', path: '/auth/me', response: { status: 200, body: { user: MOCK_USER } } },
 *       { method: 'GET', path: '/auth/refresh', response: { status: 200, body: { success: true } } },
 *     );
 *     await page.goto('/app');
 *     ...
 *   });
 */
export const test = base.extend<PolicyFixtures>({
  // Force a context where service workers cannot bypass request interception.
  context: async ({ browser, baseURL }, use, testInfo) => {
    if (typeof baseURL !== 'string' || baseURL.length === 0) {
      throw new Error(
        '[zero-write-policy] This fixture requires an explicit Playwright baseURL ' +
          'so same-origin requests can be identified without guessing a port.',
      );
    }

    const projectUse = testInfo.project.use as unknown as Record<string, unknown>;
    const context = await browser.newContext({
      ...pickContextOptions(projectUse),
      baseURL: assertLocalBaseUrl(baseURL),
      serviceWorkers: 'block',
    });

    await use(context);
    await context.close();
  },

  policy: [
    async ({ context, baseURL }, use) => {
      if (typeof baseURL !== 'string' || baseURL.length === 0) {
        throw new Error('[zero-write-policy] baseURL is required to install the policy.');
      }

      assertLocalBaseUrl(baseURL);
      const controller = new ZeroWritePolicyController(baseURL);

      await context.route('**/*', (route) => controller.handleHttp(route));
      await context.routeWebSocket('**', (socket) => controller.handleWebSocket(socket));

      await use(controller);

      // Fail the test if anything was blocked.
      controller.assertNoViolations();
    },
    { auto: true },
  ],
});

export { expect };
