import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { Pool } from "pg";
import { PGlite } from "@electric-sql/pglite";
import * as schema from "./schema";

export type AppDb = NodePgDatabase<typeof schema>;

export interface DbStatus {
  driver: "postgres" | "pglite";
  isManagedExternal: boolean;
  ready: boolean;
}

const globalForDb = globalThis as unknown as {
  __lfPgPool?: Pool;
  __lfPglite?: PGlite;
  __lfDb?: AppDb;
  __lfDbInitPromise?: Promise<AppDb>;
  __lfDbDriver?: "postgres" | "pglite";
};

function getMigrationsFolder(): string {
  return path.resolve(process.cwd(), "drizzle");
}

function resolveDatabaseDriver(): "postgres" | "pglite" {
  if (process.env.DATABASE_URL?.trim()) {
    return "postgres";
  }
  if (
    process.env.VERCEL === "1" &&
    process.env.ALLOW_EPHEMERAL_DEMO_STORAGE !== "true"
  ) {
    throw new Error(
      "DATABASE_URL is not configured in Vercel production environment. Provision Neon/Supabase PostgreSQL or set ALLOW_EPHEMERAL_DEMO_STORAGE=true explicitly."
    );
  }
  return "pglite";
}

async function initDb(): Promise<AppDb> {
  const driver = resolveDatabaseDriver();
  const migrationsFolder = getMigrationsFolder();
  const hasMigrations =
    fs.existsSync(migrationsFolder) &&
    fs.readdirSync(migrationsFolder).some((f) => f.endsWith(".sql"));

  if (driver === "postgres") {
    const pool = (globalForDb.__lfPgPool ??= new Pool({
      connectionString: process.env.DATABASE_URL!,
      max: 10,
      idleTimeoutMillis: 20_000,
    }));
    const db = drizzlePg(pool, { schema });
    if (hasMigrations) {
      const expectedMigrations = fs
        .readdirSync(migrationsFolder)
        .filter((f) => f.endsWith(".sql")).length;
      let alreadyApplied = false;
      try {
        const res = await pool.query<{ cnt: number }>(
          "SELECT count(*)::int AS cnt FROM drizzle.__drizzle_migrations"
        );
        alreadyApplied = (res.rows[0]?.cnt ?? 0) >= expectedMigrations;
      } catch {
        alreadyApplied = false;
      }
      if (!alreadyApplied) {
        await migratePg(db, { migrationsFolder });
      }
    }
    globalForDb.__lfDb = db;
    globalForDb.__lfDbDriver = "postgres";
    return db;
  }

  const pgliteDir = process.env.VITEST
    ? undefined // in-memory per Vitest process, or override via PGLITE_DATA_DIR
    : process.env.VERCEL === "1"
      ? path.join(os.tmpdir(), "learnforge-pglite")
      : path.resolve(process.cwd(), ".data", "pglite");
  if (pgliteDir) {
    fs.mkdirSync(pgliteDir, { recursive: true });
  }
  const client = (globalForDb.__lfPglite ??= pgliteDir
    ? new PGlite(pgliteDir)
    : new PGlite());
  await client.waitReady;
  const db = drizzlePglite(client, { schema }) as unknown as AppDb;
  if (hasMigrations) {
    await migratePglite(
      db as unknown as Parameters<typeof migratePglite>[0],
      { migrationsFolder }
    );
  }
  globalForDb.__lfDb = db;
  globalForDb.__lfDbDriver = "pglite";
  return db;
}

export async function getDb(): Promise<AppDb> {
  if (globalForDb.__lfDb) return globalForDb.__lfDb;
  if (!globalForDb.__lfDbInitPromise) {
    globalForDb.__lfDbInitPromise = initDb().catch((err) => {
      globalForDb.__lfDbInitPromise = undefined;
      throw err;
    });
  }
  return globalForDb.__lfDbInitPromise;
}

export function getDbStatus(): DbStatus {
  const driver =
    globalForDb.__lfDbDriver ??
    (process.env.DATABASE_URL?.trim() ? "postgres" : "pglite");
  return {
    driver,
    isManagedExternal: driver === "postgres",
    ready: Boolean(globalForDb.__lfDb),
  };
}
