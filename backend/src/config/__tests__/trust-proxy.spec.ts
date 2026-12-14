import Fastify from "fastify";
import rateLimit from "@fastify/rate-limit";
import { describe, expect, it } from "vitest";
import { parseTrustProxy, resolveTrustProxy, toFastifyTrustProxy } from "../trust-proxy.js";
import { resolveRateLimitKey } from "../rate-limit-policy.js";

describe("CZ-035 trustProxy configuration", () => {
  it("defaults to trust nothing and rejects trust-all", () => {
    expect(resolveTrustProxy({})).toBe(false);
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy("")).toBe(false);
    expect(parseTrustProxy("false")).toBe(false);
    expect(parseTrustProxy("0")).toBe(false);
    expect(() => parseTrustProxy("true")).toThrow(/TRUST_PROXY/);
  });

  it("accepts a bounded hop count or explicit trusted proxy ranges", () => {
    expect(parseTrustProxy("1")).toBe(1);
    expect(parseTrustProxy("3")).toBe(3);
    expect(() => parseTrustProxy("21")).toThrow(/TRUST_PROXY/);
    expect(parseTrustProxy("172.16.2.0/24")).toEqual(["172.16.2.0/24"]);
    expect(parseTrustProxy("127.0.0.1/32, ::1/128, loopback")).toEqual([
      "127.0.0.1/32",
      "::1/128",
      "loopback",
    ]);
    expect(parseTrustProxy("uniquelocal")).toEqual(["uniquelocal"]);
    expect(() => parseTrustProxy("not-an-ip")).toThrow(/TRUST_PROXY/);
    expect(() => parseTrustProxy("172.16.2.0/33")).toThrow(/TRUST_PROXY/);
    expect(() => parseTrustProxy("172.16.2.0/")).toThrow(/TRUST_PROXY/);
    expect(() => parseTrustProxy("127.0.0.1,")).toThrow(/TRUST_PROXY/);
  });

  it("ignores spoofed X-Forwarded-For from an untrusted peer", async () => {
    const app = Fastify({ logger: false, trustProxy: toFastifyTrustProxy(parseTrustProxy(undefined)) });
    app.get("/probe", async (request) => ({ ip: request.ip }));
    await app.ready();
    try {
      const res = await app.inject({
        method: "GET",
        url: "/probe",
        remoteAddress: "203.0.113.50",
        headers: { "x-forwarded-for": "198.51.100.1" },
      });
      expect(res.json()).toEqual({ ip: "203.0.113.50" });
    } finally {
      await app.close();
    }
  });

  it("uses the real client behind configured internal proxy hops only", async () => {
    const app = Fastify({
      logger: false,
      trustProxy: toFastifyTrustProxy(parseTrustProxy("172.16.2.0/24")),
    });
    app.get("/probe", async (request) => ({ ip: request.ip }));
    await app.ready();
    try {
      const directProxy = await app.inject({
        method: "GET",
        url: "/probe",
        remoteAddress: "172.16.2.2",
        headers: { "x-forwarded-for": "203.0.113.10" },
      });
      expect(directProxy.json()).toEqual({ ip: "203.0.113.10" });

      const nginxToTraefik = await app.inject({
        method: "GET",
        url: "/probe",
        remoteAddress: "172.16.2.6",
        headers: { "x-forwarded-for": "203.0.113.10, 172.16.2.2" },
      });
      expect(nginxToTraefik.json()).toEqual({ ip: "203.0.113.10" });

      const spoofedLeftMost = await app.inject({
        method: "GET",
        url: "/probe",
        remoteAddress: "172.16.2.6",
        headers: { "x-forwarded-for": "198.51.100.99, 203.0.113.10, 172.16.2.2" },
      });
      expect(spoofedLeftMost.json()).toEqual({ ip: "203.0.113.10" });
    } finally {
      await app.close();
    }
  });

  it("rate-limit buckets are keyed by the validated client IP, not a spoofable header", async () => {
    const app = Fastify({
      logger: false,
      trustProxy: toFastifyTrustProxy(parseTrustProxy("172.16.2.0/24")),
    });
    await app.register(rateLimit, {
      max: 1,
      timeWindow: "1 minute",
      keyGenerator: (request) => resolveRateLimitKey(request.ip, request.url),
    });
    app.get("/auth/me", async (request) => ({ ip: request.ip }));
    app.get("/public/countries", async (request) => ({ ip: request.ip }));
    await app.ready();
    try {
      const first = await app.inject({
        method: "GET",
        url: "/auth/me",
        remoteAddress: "172.16.2.2",
        headers: { "x-forwarded-for": "203.0.113.10" },
      });
      const rotatedSpoof = await app.inject({
        method: "GET",
        url: "/auth/me",
        remoteAddress: "172.16.2.2",
        headers: { "x-forwarded-for": "198.51.100.99, 203.0.113.10" },
      });
      const otherClient = await app.inject({
        method: "GET",
        url: "/auth/me",
        remoteAddress: "172.16.2.2",
        headers: { "x-forwarded-for": "203.0.113.11" },
      });
      const publicBucket = await app.inject({
        method: "GET",
        url: "/public/countries",
        remoteAddress: "172.16.2.2",
        headers: { "x-forwarded-for": "203.0.113.10" },
      });
      const untrustedSpoof = await app.inject({
        method: "GET",
        url: "/auth/me",
        remoteAddress: "203.0.113.50",
        headers: { "x-forwarded-for": "192.0.2.77" },
      });

      expect(first.statusCode).toBe(200);
      expect(first.json()).toEqual({ ip: "203.0.113.10" });
      expect(rotatedSpoof.statusCode).toBe(429);
      expect(otherClient.statusCode).toBe(200);
      expect(publicBucket.statusCode).toBe(200);
      expect(untrustedSpoof.statusCode).toBe(200);
      expect(untrustedSpoof.json()).toEqual({ ip: "203.0.113.50" });
    } finally {
      await app.close();
    }
  });
});
