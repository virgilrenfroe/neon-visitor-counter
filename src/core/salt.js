import { randomBytes } from "node:crypto";

export const SALT_PERIOD_DAYS = 30;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Format a Date as a YYYY-MM-DD UTC date string. */
export function dateKey(date = new Date()) {
  return new Date(date).toISOString().slice(0, 10);
}

/** The 30-day period number that contains the given date. */
export function periodFor(date = new Date()) {
  const days = Math.floor(new Date(date).getTime() / MS_PER_DAY);
  return Math.floor(days / SALT_PERIOD_DAYS);
}

/** The UTC start date of the period containing the given date. */
export function periodStart(date = new Date()) {
  const days = Math.floor(new Date(date).getTime() / MS_PER_DAY);
  const startDays = days - (days % SALT_PERIOD_DAYS);
  return dateKey(new Date(startDays * MS_PER_DAY));
}

/**
 * Return the salt for the current period, creating it if needed.
 * When the period changes, a new random salt is created and every older
 * salt row is deleted, so visitor codes cannot be linked across periods.
 *
 * @param {(sql: string, params?: unknown[]) => Promise<any[]>} sql
 * @param {Date} [now]
 * @returns {Promise<{period: number, salt: string, created: boolean}>}
 */
export async function ensureSalt(sql, now = new Date()) {
  const period = periodFor(now);
  const existing = await sql("SELECT salt FROM salts WHERE period = $1", [period]);
  if (existing.length > 0) {
    // Make sure no older salt survives (for example after a clock jump).
    await sql("DELETE FROM salts WHERE period <> $1", [period]);
    return { period, salt: existing[0].salt, created: false };
  }

  const salt = randomBytes(32).toString("hex");
  await sql(
    "INSERT INTO salts (period, started_on, salt) VALUES ($1, $2, $3) ON CONFLICT (period) DO NOTHING",
    [period, periodStart(now), salt]
  );
  await sql("DELETE FROM salts WHERE period <> $1", [period]);
  const rows = await sql("SELECT salt FROM salts WHERE period = $1", [period]);
  return { period, salt: rows[0].salt, created: rows[0].salt === salt };
}
