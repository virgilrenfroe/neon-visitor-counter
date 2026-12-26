import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

const here = path.dirname(fileURLToPath(import.meta.url));

/** Create an in-memory Postgres (pglite) with schema.sql applied. */
export async function makeDb() {
  const pg = new PGlite();
  const schema = await readFile(path.join(here, "..", "schema.sql"), "utf8");
  await pg.exec(schema);
  const sql = async (text, params = []) => {
    const result = await pg.query(text, params);
    return result.rows;
  };
  return { pg, sql };
}

export async function insertHit(sql, overrides = {}) {
  const h = {
    day: "2026-01-01",
    site: "default",
    path: "/",
    ref_origin: null,
    device: "desktop",
    browser: "Chrome",
    country: "US",
    visitor_code: "aaaaaaaaaaaaaaaa",
    salt_period: 1,
    is_bot: false,
    is_datacenter: false,
    ...overrides
  };
  await sql(
    `INSERT INTO hits (day, site, path, ref_origin, device, browser, country, visitor_code, salt_period, is_bot, is_datacenter)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [h.day, h.site, h.path, h.ref_origin, h.device, h.browser, h.country, h.visitor_code, h.salt_period, h.is_bot, h.is_datacenter]
  );
}
