/**
 * Statistics queries for GET /stats.
 * Views are "humans" by default (bots and datacenter hits excluded).
 */

export const VIEWS = ["humans", "bots", "all"];

export function normalizeView(view) {
  const v = String(view || "humans").toLowerCase();
  return VIEWS.includes(v) ? v : "humans";
}

function whereFor(view) {
  if (view === "bots") return "WHERE (is_bot OR is_datacenter)";
  if (view === "all") return "";
  return "WHERE NOT is_bot AND NOT is_datacenter";
}

/**
 * @param {(sql: string, params?: unknown[]) => Promise<any[]>} sql
 * @param {{view?: string, days?: number}} [options]
 */
export async function getStats(sql, options = {}) {
  const view = normalizeView(options.view);
  const days = Math.min(Math.max(Number(options.days) || 30, 1), 180);
  const where = whereFor(view);

  const totals = await sql(
    `SELECT count(*)::int AS views,
            count(DISTINCT visitor_code || ':' || salt_period)::int AS unique_visitors
     FROM hits ${where}`
  );
  const topPaths = await sql(
    `SELECT path, count(*)::int AS views
     FROM hits ${where}
     GROUP BY path ORDER BY views DESC, path ASC LIMIT 10`
  );
  const topReferrers = await sql(
    `SELECT ref_origin AS origin, count(*)::int AS views
     FROM hits ${where} ${where ? "AND" : "WHERE"} ref_origin IS NOT NULL
     GROUP BY ref_origin ORDER BY views DESC, origin ASC LIMIT 10`
  );
  const byDay = await sql(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day, count(*)::int AS views
     FROM hits ${where ? where + " AND" : "WHERE"} day >= CURRENT_DATE - $1::int
     GROUP BY day ORDER BY day ASC`,
    [days - 1]
  );

  return {
    view,
    days,
    views: Number(totals[0]?.views ?? 0),
    unique_visitors: Number(totals[0]?.unique_visitors ?? 0),
    top_paths: topPaths.map((r) => ({ path: r.path, views: Number(r.views) })),
    top_referrers: topReferrers.map((r) => ({ origin: r.origin, views: Number(r.views) })),
    by_day: byDay.map((r) => ({ day: r.day, views: Number(r.views) }))
  };
}

/** True when the origin string is listed in the comma-separated allow list. */
export function isAllowedOrigin(origin, allowedList) {
  if (!origin) return false;
  const list = Array.isArray(allowedList) ? allowedList : String(allowedList || "").split(",");
  return list.map((s) => s.trim()).filter(Boolean).includes(origin);
}

/** Constant-time bearer token check. */
export function checkBearer(authorizationHeader, expectedToken) {
  if (!expectedToken) return false;
  const header = String(authorizationHeader || "");
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const enc = new TextEncoder();
  const x = enc.encode(token);
  const y = enc.encode(String(expectedToken));
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
