import { isIP } from "node:net";

export type TrustProxySetting = boolean | number | string[];
export type FastifyTrustProxySetting = boolean | string[];

const NAMED_RANGES = new Set(["loopback", "linklocal", "uniquelocal"]);
const MAX_HOPS = 20;

function invalid(raw: string): never {
  throw new Error(
    `TRUST_PROXY must be "false"/"0", a hop count 1-${MAX_HOPS}, or a comma-separated list of trusted proxy IPs/CIDRs/named ranges (received "${raw}")`,
  );
}

function parseToken(rawToken: string, raw: string): string {
  const token = rawToken.trim();
  if (!token) invalid(raw);
  if (NAMED_RANGES.has(token)) return token;

  const slash = token.lastIndexOf("/");
  if (slash === -1) {
    if (isIP(token) === 0) invalid(raw);
    return token;
  }

  const address = token.slice(0, slash);
  const prefixText = token.slice(slash + 1);
  const family = isIP(address);
  if (family === 0 || !/^\d+$/.test(prefixText)) invalid(raw);
  const prefix = Number(prefixText);
  const maxPrefix = family === 4 ? 32 : 128;
  if (!Number.isInteger(prefix) || prefix < 1 || prefix > maxPrefix) invalid(raw);
  return token;
}

/**
 * Parse the TRUST_PROXY setting passed to Fastify.
 *
 * The default is fail-closed (`false`): no X-Forwarded-* header is trusted.
 * `true` is deliberately rejected because trusting every peer allows a client
 * to spoof its source address and bypass IP-based rate limiting / poison audit
 * records. Production must list only the reverse-proxy hops it owns (for
 * example the internal Docker network CIDR). A bounded hop count is parsed for
 * config compatibility, but Fastify 5 deliberately fails closed on numeric
 * hop-only trust because it cannot validate the immediate peer.
 */
export function parseTrustProxy(raw: string | undefined): TrustProxySetting {
  if (raw === undefined) return false;
  const value = raw.trim();
  if (value === "" || value === "0" || value.toLowerCase() === "false") return false;
  if (value.toLowerCase() === "true") invalid(raw);
  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    if (!Number.isInteger(hops) || hops < 1 || hops > MAX_HOPS) invalid(raw);
    return hops;
  }

  return value.split(",").map((token) => parseToken(token, raw));
}

export function resolveTrustProxy(env: NodeJS.ProcessEnv = process.env): TrustProxySetting {
  return parseTrustProxy(env.TRUST_PROXY);
}

/**
 * Convert the parsed policy to Fastify's accepted option type. Fastify 5
 * rejects numeric hop-only trust by failing closed, so map it to `false`.
 */
export function toFastifyTrustProxy(setting: TrustProxySetting): FastifyTrustProxySetting {
  return typeof setting === 'number' ? false : setting;
}
