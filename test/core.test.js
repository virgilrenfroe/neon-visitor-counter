import test from "node:test";
import assert from "node:assert/strict";
import { visitorCode } from "../src/core/hash.js";
import { cleanPath, refOrigin, cleanSite } from "../src/core/paths.js";
import { isBot, browserFamily, deviceClass, isDatacenterAsn } from "../src/core/bots.js";
import { ensureSalt, periodFor, SALT_PERIOD_DAYS } from "../src/core/salt.js";
import { purge, HIT_RETENTION_DAYS, SUMMARY_RETENTION_DAYS } from "../src/core/purge.js";
import { getStats, normalizeView, isAllowedOrigin, checkBearer } from "../src/core/stats.js";
import { makeDb, insertHit } from "./helpers.js";

const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

test("same IP + UA gives the same code within a period", () => {
  const a = visitorCode("salt-one", "203.0.113.5", UA);
  const b = visitorCode("salt-one", "203.0.113.5", UA);
  assert.equal(a, b);
  assert.equal(a.length, 16);
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.notEqual(a, visitorCode("salt-one", "203.0.113.6", UA));
  assert.notEqual(a, visitorCode("salt-one", "203.0.113.5", UA + " "));
});

test("a new salt gives a different code", () => {
  const oldCode = visitorCode("salt-one", "203.0.113.5", UA);
  const newCode = visitorCode("salt-two", "203.0.113.5", UA);
  assert.notEqual(oldCode, newCode);
});

test("salt rotation creates a new salt and deletes the old one", async () => {
  const { sql } = await makeDb();
  const day0 = new Date("2026-01-01T00:00:00Z");
  const first = await ensureSalt(sql, day0);
  assert.equal(first.salt.length, 64);
  assert.equal(first.period, periodFor(day0));

  const later = new Date(day0.getTime() + (SALT_PERIOD_DAYS + 1) * 86400000);
  const second = await ensureSalt(sql, later);
  assert.notEqual(second.period, first.period);
  assert.notEqual(second.salt, first.salt);

  const rows = await sql("SELECT period, salt FROM salts");
  assert.equal(rows.length, 1, "only the current salt row remains");
  assert.equal(rows[0].period, second.period);
  assert.equal(rows[0].salt, second.salt);

  // Same period again returns the same salt.
  const again = await ensureSalt(sql, later);
  assert.equal(again.salt, second.salt);
});

test("paths lose query strings, hashes and control characters", () => {
  assert.equal(cleanPath("/lesson?token=abc#section"), "/lesson");
  assert.equal(cleanPath("https://example.com/a/b?x=1#y"), "/a/b");
  assert.equal(cleanPath(""), "/");
  assert.equal(cleanPath(undefined), "/");
  assert.equal(cleanPath("no-slash?q=1"), "/no-slash");
  assert.ok(!cleanPath("/x".repeat(1000)).includes("?"));
  assert.ok(cleanPath("/x".repeat(1000)).length <= 512);
});

test("referrers are reduced to their origin", () => {
  assert.equal(refOrigin("https://example.com/page?q=1#h"), "https://example.com");
  assert.equal(refOrigin("https://sub.example.org:8443/a"), "https://sub.example.org:8443");
  assert.equal(refOrigin("javascript:alert(1)"), null);
  assert.equal(refOrigin(""), null);
  assert.equal(refOrigin(undefined), null);
});

test("site labels are cleaned", () => {
  assert.equal(cleanSite("My Site!"), "mysite");
  assert.equal(cleanSite(""), "default");
  assert.equal(cleanSite(null), "default");
});

test("known bot User-Agents are flagged", () => {
  assert.equal(isBot("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"), true);
  assert.equal(isBot("curl/8.0.1"), true);
  assert.equal(isBot("python-requests/2.31.0"), true);
  assert.equal(isBot(""), true, "missing UA counts as a bot");
  assert.equal(isBot(UA), false);
  assert.equal(isBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1"), false);
});

test("browser family and device class are derived, not stored raw", () => {
  assert.equal(browserFamily(UA), "Chrome");
  assert.equal(browserFamily("Mozilla/5.0 (X11; rv:120.0) Gecko/20100101 Firefox/120.0"), "Firefox");
  assert.equal(browserFamily("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"), "Safari");
  assert.equal(browserFamily("Mozilla/5.0 Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0"), "Edge");
  assert.equal(browserFamily("Googlebot/2.1"), "bot");
  assert.equal(deviceClass(UA), "desktop");
  assert.equal(deviceClass("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148 Safari/604.1"), "mobile");
  assert.equal(deviceClass("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) Safari/604.1"), "tablet");
  assert.equal(deviceClass("Googlebot/2.1"), "bot");
});

test("datacenter ASN check", () => {
  assert.equal(isDatacenterAsn(13335), true);
  assert.equal(isDatacenterAsn(null), false);
  assert.equal(isDatacenterAsn(999999), false);
});

test("purge folds and deletes hits older than 30 days and drops old summaries", async () => {
  const { sql } = await makeDb();
  const now = new Date("2026-03-01T12:00:00Z");
  const old = "2026-01-01"; // 59 days before now
  const recent = "2026-02-25"; // 4 days before now
  const veryOld = "2025-07-01"; // summary should expire

  await insertHit(sql, { day: old, path: "/a", visitor_code: "1111111111111111" });
  await insertHit(sql, { day: old, path: "/a", visitor_code: "1111111111111111" });
  await insertHit(sql, { day: old, path: "/a", visitor_code: "2222222222222222", is_bot: true });
  await insertHit(sql, { day: old, path: "/b", visitor_code: "3333333333333333" });
  await insertHit(sql, { day: recent, path: "/a", visitor_code: "4444444444444444" });
  await sql(
    `INSERT INTO daily_summary (day, site, path, views, human_views) VALUES ($1, 'default', '/old', 5, 5)`,
    [veryOld]
  );

  const H = HIT_RETENTION_DAYS;
  const S = SUMMARY_RETENTION_DAYS;
  assert.equal(H, 30);
  assert.equal(S, 180);

  const result = await purge(sql, now);
  assert.equal(result.deletedHits, 4);

  const remaining = await sql("SELECT day, path FROM hits");
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].path, "/a");

  const summary = await sql("SELECT to_char(day, 'YYYY-MM-DD') AS day, path, views, human_views FROM daily_summary ORDER BY path");
  assert.deepEqual(summary.map((r) => [r.day, r.path, r.views, r.human_views]), [
    [old, "/a", 3, 2],
    [old, "/b", 1, 1]
  ]);

  // summary has no visitor_code column and never will hold codes
  const cols = await sql("SELECT column_name FROM information_schema.columns WHERE table_name = 'daily_summary'");
  assert.ok(!cols.some((c) => c.column_name === "visitor_code"));
});

test("stored row contains no IP and no full User-Agent", async () => {
  const { sql } = await makeDb();
  const { ensureSalt } = await import("../src/core/salt.js");
  const now = new Date("2026-01-05T00:00:00Z");
  const { period, salt } = await ensureSalt(sql, now);
  const ip = "198.51.100.23";
  const code = visitorCode(salt, ip, UA);
  await insertHit(sql, {
    day: "2026-01-05",
    visitor_code: code,
    salt_period: period,
    browser: browserFamily(UA),
    device: deviceClass(UA),
    country: "US"
  });
  const rows = await sql("SELECT * FROM hits");
  const flat = JSON.stringify(rows);
  assert.ok(!flat.includes(ip), "IP must not be stored");
  assert.ok(!flat.includes("Mozilla/5.0"), "full User-Agent must not be stored");
  assert.ok(!flat.includes("Chrome/120"), "full User-Agent must not be stored");
  assert.ok(flat.includes(code));
});

test("humans is the default stats view; bots view shows bots", async () => {
  const { sql } = await makeDb();
  await insertHit(sql, { day: "2026-01-02", path: "/a", visitor_code: "1111111111111111" });
  await insertHit(sql, { day: "2026-01-02", path: "/a", visitor_code: "1111111111111111" });
  await insertHit(sql, { day: "2026-01-02", path: "/a", visitor_code: "2222222222222222", is_bot: true });
  await insertHit(sql, { day: "2026-01-02", path: "/b", visitor_code: "3333333333333333", is_datacenter: true });

  const humans = await getStats(sql, {});
  assert.equal(humans.view, "humans");
  assert.equal(humans.views, 2);
  assert.equal(humans.unique_visitors, 1);
  assert.deepEqual(humans.top_paths, [{ path: "/a", views: 2 }]);

  const bots = await getStats(sql, { view: "bots" });
  assert.equal(bots.views, 2);

  const all = await getStats(sql, { view: "all" });
  assert.equal(all.views, 4);

  assert.equal(normalizeView("nonsense"), "humans");
  assert.equal(normalizeView(null), "humans");
});

test("stats include top referrer origins", async () => {
  const { sql } = await makeDb();
  await insertHit(sql, { ref_origin: "https://search.example", visitor_code: "1111111111111111" });
  await insertHit(sql, { ref_origin: "https://search.example", visitor_code: "2222222222222222" });
  await insertHit(sql, { ref_origin: null, visitor_code: "3333333333333333" });
  const stats = await getStats(sql);
  assert.deepEqual(stats.top_referrers, [{ origin: "https://search.example", views: 2 }]);
});

test("allowed origins and bearer token checks", () => {
  const list = "https://example.com, https://www.example.com";
  assert.equal(isAllowedOrigin("https://example.com", list), true);
  assert.equal(isAllowedOrigin("https://evil.example", list), false);
  assert.equal(isAllowedOrigin("", list), false);
  assert.equal(checkBearer("Bearer secret-token", "secret-token"), true);
  assert.equal(checkBearer("Bearer wrong", "secret-token"), false);
  assert.equal(checkBearer("", "secret-token"), false);
  assert.equal(checkBearer("Bearer secret-token", ""), false);
});
