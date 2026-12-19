import "server-only";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = PostgresJsDatabase<typeof schema>;

/**
 * One pool per server instance. Kept small on purpose: serverless instances multiply,
 * and a hosted Postgres (Neon) pooler fans them in. Override with DB_POOL_MAX.
 * `prepare: false` keeps it compatible with transaction-mode poolers (PgBouncer / Neon).
 */
const globalForDb = globalThis as unknown as { __lyorSql?: postgres.Sql; __lyorDb?: Db };

export function getDb(): Db {
  if (globalForDb.__lyorDb) return globalForDb.__lyorDb;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local and fill it in.");
  const sql = postgres(url, {
    max: Number(process.env.DB_POOL_MAX ?? 5),
    idle_timeout: 20,
    connect_timeout: 10,
    prepare: false,
  });
  globalForDb.__lyorSql = sql;
  globalForDb.__lyorDb = drizzle(sql, { schema });
  return globalForDb.__lyorDb;
}

export async function closeDb(): Promise<void> {
  await globalForDb.__lyorSql?.end({ timeout: 5 });
  globalForDb.__lyorSql = undefined;
  globalForDb.__lyorDb = undefined;
}
