#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(here, "..", "schema.sql");

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("DATABASE_URL is not set. Copy .env.example and fill it in.");
    process.exit(1);
  }
  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(connectionString);
  const schema = await readFile(schemaPath, "utf8");

  // neon() runs one statement per call, so split on semicolons (the schema has
  // no functions or dollar-quoted blocks).
  const statements = schema
    .replace(/--[^\n]*/g, "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);

  for (const statement of statements) {
    await sql(statement);
  }
  console.log(`Applied ${statements.length} statements from schema.sql.`);
}

main().catch((err) => {
  console.error("Migration failed:", err.message);
  process.exit(1);
});
