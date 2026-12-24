/**
 * Apply db/schema.sql to DATABASE_URL.
 * Run: npm run db:migrate
 */
import { readFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import pg from "pg";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const url = (process.env.DATABASE_URL || "").trim();

async function main() {
  if (!url) {
    console.error("DATABASE_URL is required");
    process.exit(1);
  }
  const sql = await readFile(path.join(root, "db", "schema.sql"), "utf8");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(sql);
    console.log("schema applied ok");
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
