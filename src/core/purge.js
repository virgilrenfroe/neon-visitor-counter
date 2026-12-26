import { dateKey } from "./salt.js";

export const HIT_RETENTION_DAYS = 30;
export const SUMMARY_RETENTION_DAYS = 180;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function daysAgo(now, days) {
  return dateKey(new Date(new Date(now).getTime() - days * MS_PER_DAY));
}

export const FOLD_HITS_SQL = `
INSERT INTO daily_summary (day, site, path, views, human_views)
SELECT day, site, path,
       count(*)::int AS views,
       count(*) FILTER (WHERE NOT is_bot AND NOT is_datacenter)::int AS human_views
FROM hits
WHERE day < $1
GROUP BY day, site, path
ON CONFLICT (day, site, path) DO UPDATE
SET views = daily_summary.views + EXCLUDED.views,
    human_views = daily_summary.human_views + EXCLUDED.human_views
RETURNING 1
`;

export const DELETE_OLD_HITS_SQL = `
WITH deleted AS (DELETE FROM hits WHERE day < $1 RETURNING 1)
SELECT count(*)::int AS deleted FROM deleted
`;

export const DELETE_OLD_SUMMARY_SQL = `
WITH deleted AS (DELETE FROM daily_summary WHERE day < $1 RETURNING 1)
SELECT count(*)::int AS deleted FROM deleted
`;

/**
 * Fold hits older than 30 days into daily_summary (counts only), delete those
 * hits, then delete daily_summary rows older than 180 days.
 *
 * @param {(sql: string, params?: unknown[]) => Promise<any[]>} sql
 * @param {Date} [now]
 */
export async function purge(sql, now = new Date()) {
  const hitCutoff = daysAgo(now, HIT_RETENTION_DAYS);
  const summaryCutoff = daysAgo(now, SUMMARY_RETENTION_DAYS);

  const folded = await sql(FOLD_HITS_SQL, [hitCutoff]);
  const deletedHits = await sql(DELETE_OLD_HITS_SQL, [hitCutoff]);
  const deletedSummary = await sql(DELETE_OLD_SUMMARY_SQL, [summaryCutoff]);

  return {
    foldedRows: Array.isArray(folded) ? folded.length : 0,
    deletedHits: Number(deletedHits?.[0]?.deleted ?? 0),
    deletedSummary: Number(deletedSummary?.[0]?.deleted ?? 0),
    hitCutoff,
    summaryCutoff
  };
}

// Opportunistic purge throttle: at most once an hour, per process / isolate.
let lastPurgeAt = 0;
export const PURGE_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Run purge() if it has not run in the last hour. Returns true when it ran.
 *
 * @param {(sql: string, params?: unknown[]) => Promise<any[]>} sql
 * @param {Date} [now]
 */
export async function maybePurge(sql, now = new Date()) {
  const t = new Date(now).getTime();
  if (t - lastPurgeAt < PURGE_INTERVAL_MS) return false;
  lastPurgeAt = t;
  try {
    await purge(sql, now);
  } catch (err) {
    // Never let maintenance break a page view: swallow and try again next hour.
    console.error("purge failed:", err?.message || err);
  }
  return true;
}

/** For tests only. */
export function resetPurgeClock() {
  lastPurgeAt = 0;
}
