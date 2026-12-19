import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "@/lib/db/schema";
import type { Db } from "@/lib/db/client";

export const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? "postgres://lyor:lyor@localhost:5432/lyor_handover_test";

export async function freshTestDb(): Promise<{ db: Db; sql: postgres.Sql; close: () => Promise<void> }> {
  const sql = postgres(TEST_DB_URL, { max: 10, prepare: false, onnotice: () => {} });
  await sql`drop schema if exists public cascade`;
  await sql`drop schema if exists drizzle cascade`;
  await sql`create schema public`;
  const db = drizzle(sql, { schema });
  await migrate(db, { migrationsFolder: "./drizzle" });
  return { db, sql, close: () => sql.end({ timeout: 5 }) };
}
