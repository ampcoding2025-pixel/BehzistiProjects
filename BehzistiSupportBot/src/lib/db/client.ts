import { Pool, type QueryResultRow } from "pg";

let pool: Pool | null = null;

export function getStorageBackend(): "json" | "postgres" {
  const raw = (process.env.STORAGE_BACKEND || "json").trim().toLowerCase();
  if (raw === "postgres" || raw === "pg" || raw === "postgresql") return "postgres";
  return "json";
}

export function getDatabaseUrl(): string | null {
  const url = (process.env.DATABASE_URL || "").trim();
  return url || null;
}

export function getPool(): Pool {
  if (pool) return pool;
  const url = getDatabaseUrl();
  if (!url) {
    throw new Error("DATABASE_URL is required when STORAGE_BACKEND=postgres");
  }
  pool = new Pool({
    connectionString: url,
    max: Number(process.env.PG_POOL_MAX || 5),
    idleTimeoutMillis: 30_000,
  });
  return pool;
}

export async function dbQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[],
) {
  return getPool().query<T>(text, params);
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
