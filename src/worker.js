// Cloudflare Worker endpoint for neon-visitor-counter.
// Uses @neondatabase/serverless over HTTP (the neon() function).

import { neon } from "@neondatabase/serverless";
import { visitorCode } from "./core/hash.js";
import { isBot, isDatacenterAsn, browserFamily, deviceClass } from "./core/bots.js";
import { cleanPath, refOrigin, cleanSite } from "./core/paths.js";
import { ensureSalt, dateKey } from "./core/salt.js";
import { maybePurge } from "./core/purge.js";
import { getStats, normalizeView, isAllowedOrigin, checkBearer } from "./core/stats.js";
import DASHBOARD_HTML from "./dashboard.html";

const MAX_BODY_BYTES = 4096;

// Simple per-minute rate limit, per isolate, keyed by IP hash input.
// This is a best-effort shield, not a billing guarantee.
const RATE_LIMIT_PER_MINUTE = 120;
const rateBuckets = new Map();

function ipKey(ip) {
  // Hash the IP in memory so the rate-limit map never holds a raw address.
  let h = 2166136261;
  const s = String(ip || "unknown");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

function rateLimited(ip, nowMs) {
  const minute = Math.floor(nowMs / 60000);
  const key = `${ipKey(ip)}|${minute}`;
  const count = (rateBuckets.get(key) || 0) + 1;
  rateBuckets.set(key, count);
  if (rateBuckets.size > 5000) {
    for (const k of rateBuckets.keys()) {
      if (!k.endsWith(`|${minute}`)) rateBuckets.delete(k);
      if (rateBuckets.size <= 2500) break;
    }
  }
  return count > RATE_LIMIT_PER_MINUTE;
}

function parseOrigins(value) {
  return new Set(
    String(value || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

function corsHeaders(origin, allowed) {
  const headers = { Vary: "Origin" };
  if (origin && allowed.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

function json(body, status, origin, allowed) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...corsHeaders(origin, allowed)
    }
  });
}

/** Constant-time string comparison. */
function safeEqual(a, b) {
  const enc = new TextEncoder();
  const x = enc.encode(String(a ?? ""));
  const y = enc.encode(String(b ?? ""));
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) {
    diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  }
  return diff === 0;
}

function makeSql(env) {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const client = neon(env.DATABASE_URL);
  return async (text, params = []) => {
    const result = await client.query(text, params);
    return Array.isArray(result) ? result : result?.rows || [];
  };
}

async function handleCollect(request, env, origin, allowed) {
  let payload = {};
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
    return json({ ok: false, error: "body too large" }, 413, origin, allowed);
  }
  try {
    payload = raw ? JSON.parse(raw) : {};
  } catch {
    return json({ ok: false, error: "invalid json" }, 400, origin, allowed);
  }
  if (payload === null || typeof payload !== "object") {
    return json({ ok: false, error: "invalid json" }, 400, origin, allowed);
  }

  // IP and User-Agent always come from the request itself, never the body.
  const ip =
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "";
  const ua = request.headers.get("User-Agent") || "";

  if (rateLimited(ip || "unknown", Date.now())) {
    return json({ ok: false, error: "rate limited" }, 429, origin, allowed);
  }

  const sql = makeSql(env);
  const now = new Date();
  const { period, salt } = await ensureSalt(sql, now);

  const pathName = cleanPath(payload.path);
  const referrer = refOrigin(payload.referrer);
  const site = cleanSite(payload.site);
  const bot = isBot(ua);
  const datacenter = isDatacenterAsn(request.cf?.asn);
  const browser = browserFamily(ua);
  const device = deviceClass(ua);
  const country =
    typeof request.cf?.country === "string" && /^[A-Z]{2}$/.test(request.cf.country)
      ? request.cf.country
      : null;
  const code = visitorCode(salt, ip, ua);

  await sql(
    `INSERT INTO hits (day, site, path, ref_origin, device, browser, country, visitor_code, salt_period, is_bot, is_datacenter)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [dateKey(now), site, pathName, referrer, device, browser, country, code, period, bot, datacenter]
  );

  // Opportunistic maintenance (at most once an hour per isolate).
  await maybePurge(sql, now);

  return json({ ok: true }, 202, origin, allowed);
}

async function handleStats(request, env, origin, allowed) {
  if (!checkBearer(request.headers.get("Authorization"), env.STATS_TOKEN)) {
    return json({ ok: false, error: "unauthorized" }, 401, origin, allowed);
  }
  const url = new URL(request.url);
  const view = normalizeView(url.searchParams.get("view"));
  const days = Number(url.searchParams.get("days") || 30);
  const sql = makeSql(env);
  const stats = await getStats(sql, { view, days });
  return json(stats, 200, origin, allowed);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const allowed = parseOrigins(env.ALLOWED_ORIGINS);

    if (request.method === "OPTIONS") {
      if (origin && !allowed.has(origin)) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders(origin, allowed) });
    }

    if (url.pathname === "/collect") {
      if (request.method !== "POST") {
        return json({ ok: false, error: "method not allowed" }, 405, origin, allowed);
      }
      if (!isAllowedOrigin(origin, env.ALLOWED_ORIGINS)) {
        return json({ ok: false, error: "origin not allowed" }, 403, origin, allowed);
      }
      try {
        return await handleCollect(request, env, origin, allowed);
      } catch (err) {
        console.error("collect failed:", err?.message || err);
        return json({ ok: false, error: "server error" }, 500, origin, allowed);
      }
    }

    if (url.pathname === "/stats") {
      if (request.method !== "GET") {
        return json({ ok: false, error: "method not allowed" }, 405, origin, allowed);
      }
      try {
        return await handleStats(request, env, origin, allowed);
      } catch (err) {
        console.error("stats failed:", err?.message || err);
        return json({ ok: false, error: "server error" }, 500, origin, allowed);
      }
    }

    if (url.pathname === "/dashboard") {
      return new Response(DASHBOARD_HTML, {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }
      });
    }

    return json({ ok: false, error: "not found" }, 404, origin, allowed);
  },

  // Cron Trigger (daily): fold and purge.
  async scheduled(_event, env) {
    const sql = makeSql(env);
    const { purge } = await import("./core/purge.js");
    await purge(sql, new Date());
  }
};
