// Optional Node.js adapter: a small HTTP server that shares the core logic
// with the Cloudflare Worker. Run with DATABASE_URL, ALLOWED_ORIGINS and
// STATS_TOKEN set in the environment.

import http from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { neon } from "@neondatabase/serverless";
import { visitorCode } from "./core/hash.js";
import { isBot, isDatacenterAsn, browserFamily, deviceClass } from "./core/bots.js";
import { cleanPath, refOrigin, cleanSite } from "./core/paths.js";
import { ensureSalt, dateKey } from "./core/salt.js";
import { purge, maybePurge } from "./core/purge.js";
import { getStats, normalizeView } from "./core/stats.js";

const MAX_BODY_BYTES = 4096;
const here = path.dirname(fileURLToPath(import.meta.url));

export function createApp(env = process.env) {
  const allowed = new Set(
    String(env.ALLOWED_ORIGINS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const client = neon(env.DATABASE_URL);
  const sql = async (text, params = []) => {
    const rows = await client.query(text, params);
    return Array.isArray(rows) ? rows : rows?.rows || [];
  };
  const dashboardPath = path.join(here, "dashboard.html");

  function cors(origin) {
    const headers = { Vary: "Origin" };
    if (origin && allowed.has(origin)) {
      headers["Access-Control-Allow-Origin"] = origin;
      headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
      headers["Access-Control-Allow-Headers"] = "Content-Type";
    }
    return headers;
  }

  function send(res, status, body, headers = {}) {
    res.writeHead(status, { "Cache-Control": "no-store", ...headers });
    res.end(typeof body === "string" || body === null ? body : JSON.stringify(body));
  }

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const origin = req.headers.origin || "";
    const base = cors(origin);

    try {
      if (req.method === "OPTIONS") {
        if (origin && !allowed.has(origin)) return send(res, 403, null);
        return send(res, 204, null, base);
      }

      if (url.pathname === "/collect" && req.method === "POST") {
        if (!origin || !allowed.has(origin)) {
          return send(res, 403, { ok: false, error: "origin not allowed" }, base);
        }
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            return send(res, 413, { ok: false, error: "body too large" }, base);
          }
          chunks.push(chunk);
        }
        let payload = {};
        try {
          payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        } catch {
          return send(res, 400, { ok: false, error: "invalid json" }, base);
        }
        const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket.remoteAddress || "";
        const ua = req.headers["user-agent"] || "";
        const now = new Date();
        const { period, salt } = await ensureSalt(sql, now);
        const code = visitorCode(salt, ip, ua);
        await sql(
          `INSERT INTO hits (day, site, path, ref_origin, device, browser, country, visitor_code, salt_period, is_bot, is_datacenter)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            dateKey(now),
            cleanSite(payload.site),
            cleanPath(payload.path),
            refOrigin(payload.referrer),
            deviceClass(ua),
            browserFamily(ua),
            null,
            code,
            period,
            isBot(ua),
            isDatacenterAsn(null)
          ]
        );
        await maybePurge(sql, now);
        return send(res, 202, { ok: true }, base);
      }

      if (url.pathname === "/stats" && req.method === "GET") {
        const auth = req.headers.authorization || "";
        const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        if (!env.STATS_TOKEN || token !== env.STATS_TOKEN) {
          return send(res, 401, { ok: false, error: "unauthorized" }, base);
        }
        const stats = await getStats(sql, {
          view: normalizeView(url.searchParams.get("view")),
          days: Number(url.searchParams.get("days") || 30)
        });
        return send(res, 200, stats, { ...base, "Content-Type": "application/json" });
      }

      if (url.pathname === "/dashboard" && req.method === "GET") {
        const html = await readFile(dashboardPath, "utf8");
        return send(res, 200, html, { "Content-Type": "text/html; charset=utf-8" });
      }

      return send(res, 404, { ok: false, error: "not found" }, base);
    } catch (err) {
      console.error("request failed:", err?.message || err);
      return send(res, 500, { ok: false, error: "server error" }, base);
    }
  });
}

// Run directly: node src/node-server.js
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const port = Number(process.env.PORT || 8787);
  createApp(process.env).listen(port, () => {
    console.log(`neon-visitor-counter node adapter on http://localhost:${port}`);
  });
}
