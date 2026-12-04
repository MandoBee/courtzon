/**
 * Manual E2E script write policy (B-06).
 *
 * `backend/scripts/e2e-*.mjs` are operator-run scripts that write to the local
 * Docker backend/database. A hardcoded BASE URL is not a safety policy, so this
 * module provides the same fail-closed contract as the Playwright policy:
 *
 *  - an explicit registration (fixed token + campaign + validated targets) is
 *    required before any write-capable HTTP or SQL operation;
 *  - targets must be loopback: HTTP on port 3000/3001, MySQL on 3307 with the
 *    `courtzon_v3` database; anything else is rejected;
 *  - each HTTP request re-validates its own origin/port (no env override can
 *    redirect a write silently);
 *  - read-only operations (GET/HEAD/OPTIONS, SELECT/SHOW/DESCRIBE/EXPLAIN) are
 *    always available;
 *  - the guard runs before `fetch`, `pool.execute` and `pool.query`; nothing is
 *    sent or executed after a denial;
 *  - messages never include credentials, bodies, headers, or query strings.
 */
export const MANUAL_WRITE_POLICY_TOKEN = 'COURTZON_MANUAL_E2E_WRITE_POLICY_V1';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const ALLOWED_HTTP_PORTS = new Set([3000, 3001]);
const ALLOWED_DB_PORT = 3307;
const ALLOWED_DB_NAME = 'courtzon_v3';
const READ_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const READ_SQL_KEYWORDS = new Set(['SELECT', 'SHOW', 'DESCRIBE', 'DESC', 'EXPLAIN']);

let registration = null;

function normalize(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function assertLoopbackHost(host, label) {
  if (!LOOPBACK_HOSTS.has(normalize(host).toLowerCase())) {
    throw new Error(`[manual-write-policy] ${label} host "${host}" is not a loopback host.`);
  }
}

function validateHttpTarget(target) {
  if (!target || typeof target !== 'object') {
    throw new Error('[manual-write-policy] HTTP target is required.');
  }
  assertLoopbackHost(target.host, 'HTTP');
  if (!ALLOWED_HTTP_PORTS.has(Number(target.port))) {
    throw new Error(
      `[manual-write-policy] HTTP port ${target.port} is not an approved local port (3000/3001).`,
    );
  }
}

function validateDbTarget(target) {
  if (!target || typeof target !== 'object') {
    throw new Error('[manual-write-policy] Database target is required.');
  }
  assertLoopbackHost(target.host, 'Database');
  if (Number(target.port) !== ALLOWED_DB_PORT) {
    throw new Error(
      `[manual-write-policy] Database port ${target.port} is not the local test port ${ALLOWED_DB_PORT}.`,
    );
  }
  if (normalize(target.database) !== ALLOWED_DB_NAME) {
    throw new Error(
      `[manual-write-policy] Database "${target.database}" is not the approved local test database.`,
    );
  }
}

/** Register the policy explicitly. Throws on any invalid field. */
export function registerManualWritePolicy(reg) {
  if (!reg || typeof reg !== 'object') {
    throw new Error('[manual-write-policy] Registration must be an object.');
  }
  if (reg.token !== MANUAL_WRITE_POLICY_TOKEN) {
    throw new Error('[manual-write-policy] Registration refused: invalid policy token.');
  }
  if (reg.mode !== 'approved-local' && reg.mode !== 'deny-writes') {
    throw new Error(`[manual-write-policy] Registration refused: unknown mode "${reg.mode}".`);
  }
  if (typeof reg.campaign !== 'string' || reg.campaign.trim().length === 0) {
    throw new Error('[manual-write-policy] Registration refused: campaign id is required.');
  }
  validateHttpTarget(reg.http);
  validateDbTarget(reg.database);

  registration = Object.freeze({
    mode: reg.mode,
    token: reg.token,
    campaign: reg.campaign,
    http: Object.freeze({ host: reg.http.host, port: Number(reg.http.port) }),
    database: Object.freeze({
      host: reg.database.host,
      port: Number(reg.database.port),
      database: reg.database.database,
    }),
  });
}

export function resetManualWritePolicy() {
  registration = null;
}

export function getManualWritePolicy() {
  return registration;
}

/** Fail-closed gate for any write-capable operation. */
export function assertManualWriteAllowed(operation) {
  if (!registration) {
    throw new Error(
      `[manual-write-policy] Blocked ${operation}: no write policy registered ` +
        'for this manual E2E script.',
    );
  }
  if (registration.mode === 'deny-writes') {
    throw new Error(
      `[manual-write-policy] Blocked ${operation}: deny-writes mode is active.`,
    );
  }
}

export function isReadOnlyHttpMethod(method) {
  return READ_HTTP_METHODS.has(String(method || 'GET').toUpperCase());
}

/** Conservative SQL classification: only explicit read statements pass. */
export function isReadOnlySql(sql) {
  const head = String(sql || '').trimStart().split(/\s+/)[0].toUpperCase();
  return READ_SQL_KEYWORDS.has(head);
}

/** Validate and gate an HTTP request before it reaches the transport. */
export function assertHttpRequestAllowed(method, url) {
  const upper = String(method || 'GET').toUpperCase();
  if (isReadOnlyHttpMethod(upper)) return;

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`[manual-write-policy] Blocked ${upper} <invalid-url>: unparseable URL.`);
  }
  assertLoopbackHost(parsed.hostname, 'HTTP');
  const port = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;
  if (!ALLOWED_HTTP_PORTS.has(port)) {
    throw new Error(
      `[manual-write-policy] Blocked ${upper} ${parsed.origin}${parsed.pathname}: ` +
        `port ${port} is not an approved local port.`,
    );
  }
  assertManualWriteAllowed(`${upper} ${parsed.origin}${parsed.pathname}`);
}

/** Gate a SQL statement; read-only statements pass without registration. */
export function assertSqlAllowed(sql) {
  if (isReadOnlySql(sql)) return;
  const head = String(sql || '').trimStart().split(/\s+/)[0].toUpperCase() || '<sql>';
  assertManualWriteAllowed(`SQL ${head}`);
}

/** Guarded Node fetch: policy is evaluated before the transport. */
export async function guardedFetch(url, init = {}) {
  assertHttpRequestAllowed(init.method, url);
  return fetch(url, init);
}

/** Guarded pool.execute: policy is evaluated before the SQL transport. */
export async function guardedExecute(pool, sql, params = []) {
  assertSqlAllowed(sql);
  return pool.execute(sql, params);
}

/** Validate a database target explicitly (used before importing backend modules). */
export function assertManualDatabaseTarget(target) {
  validateDbTarget(target);
  if (registration) {
    const sameHost = normalize(target.host || '').toLowerCase() ===
      normalize(registration.database.host).toLowerCase();
    if (!sameHost || Number(target.port) !== registration.database.port ||
        normalize(target.database) !== registration.database.database) {
      throw new Error('[manual-write-policy] Database target does not match the registered policy target.');
    }
  }
}

/**
 * Create a mysql pool whose execute/query are guarded. The pool config is
 * validated before `createPool` is called (no connection on a bad target).
 */
export function createGuardedPool(mysql, config) {
  validateDbTarget(config);
  if (registration) {
    const sameHost = normalize(config.host || '').toLowerCase() ===
      normalize(registration.database.host).toLowerCase();
    if (!sameHost || Number(config.port) !== registration.database.port ||
        normalize(config.database) !== registration.database.database) {
      throw new Error('[manual-write-policy] Pool target does not match the registered policy target.');
    }
  }

  const pool = mysql.createPool(config);
  for (const method of ['execute', 'query']) {
    const original = pool[method].bind(pool);
    pool[method] = async (sql, params) => {
      assertSqlAllowed(sql);
      return original(sql, params);
    };
  }
  return pool;
}

/**
 * Wrap the global fetch so every call site in a manual script is guarded.
 * Safe to call more than once.
 */
export function installGuardedFetch() {
  if (typeof globalThis.fetch !== 'function') return;
  if (globalThis.fetch.__courtzonGuarded) return;

  const original = globalThis.fetch;
  const wrapped = async (input, init) => {
    const url = typeof input === 'string' ? input : input?.url;
    const method = init?.method || (typeof input === 'object' ? input?.method : undefined) || 'GET';
    assertHttpRequestAllowed(method, url);
    return original(input, init);
  };
  wrapped.__courtzonGuarded = true;
  globalThis.fetch = wrapped;
}
