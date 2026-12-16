/**
 * Database access: one Drizzle instance over one of two drivers.
 *
 * - `DATABASE_URL` set → Neon Postgres through `@neondatabase/serverless` (WebSocket pool, so
 *   interactive transactions work). Its migrations run before deployment (`yarn db:migrate`).
 * - `DATABASE_URL` unset → embedded Postgres (PGlite) in `database.pgliteDataDir`; migrations run on
 *   first use, and an empty demo snapshot is filled with generated phantom cases when
 *   `database.seedPhantomWhenEmpty` is on.
 *
 * Both drivers expose the same `Database` type, so services never know which one runs. Tests swap
 * in an in-memory instance with {@link setDatabase}.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { SERVER_CONFIG } from "@/server/config";
import * as schema from "@/server/db/schema";
import { logger } from "@/modules/logger";

/** The Drizzle database (or a transaction: it has the same query API). */
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

/** Folder of the generated SQL migrations. */
export const MIGRATIONS_FOLDER = path.join(
  process.cwd(),
  "server/db/migrations",
);

/** Thrown when the database cannot be reached; the route layer answers 503. */
export class DatabaseUnavailableError extends Error {
  override name = "DatabaseUnavailableError";
}

/** Holder kept on `globalThis` so live reload in development reuses one connection. */
interface DatabaseHolder {
  promise?: Promise<Database>;
}

const holder: DatabaseHolder = ((
  globalThis as { __rwDatabase?: DatabaseHolder }
).__rwDatabase ??= {});

/**
 * Opens an embedded PGlite database and applies the migrations.
 *
 * @param dataDir - Folder of the data files, or `undefined` for an in-memory database.
 * @returns The migrated database and a function closing it.
 */
export const openPgliteDatabase = async (
  dataDir?: string,
): Promise<{ database: Database; close: () => Promise<void> }> => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  // PGlite creates only the last folder of its path.
  if (dataDir) await mkdir(dataDir, { recursive: true });
  const client = dataDir ? new PGlite(dataDir) : new PGlite();
  const database = drizzle({ client, schema });
  await migrate(database, { migrationsFolder: MIGRATIONS_FOLDER });
  return { database, close: () => client.close() };
};

/**
 * Opens the Neon pool for `connectionString`.
 *
 * @param connectionString - Postgres URL.
 * @returns The database (no migration: those run before deployment).
 */
const openNeonDatabase = async (
  connectionString: string,
): Promise<Database> => {
  const { Pool } = await import("@neondatabase/serverless");
  const { drizzle } = await import("drizzle-orm/neon-serverless");
  return drizzle({ client: new Pool({ connectionString }), schema });
};

/**
 * Opens the configured database.
 *
 * @returns The database for this process.
 */
const openConfiguredDatabase = async (): Promise<Database> => {
  const connectionString = process.env.DATABASE_URL;
  if (connectionString) return openNeonDatabase(connectionString);
  const dataDir = path.resolve(
    process.cwd(),
    SERVER_CONFIG.database.pgliteDataDir,
  );
  const { database } = await openPgliteDatabase(dataDir);
  if (SERVER_CONFIG.database.seedPhantomWhenEmpty) {
    // A failed fill leaves a working, empty database; the next process start tries again.
    const { seedPhantomIfEmpty } = await import("@/server/demo/bootstrap");
    await seedPhantomIfEmpty(database).catch((error: unknown) =>
      logger.error("phantom seeding failed", {}, error),
    );
  }
  return database;
};

/**
 * Returns the process-wide database, opening it on first call.
 *
 * @returns The database.
 * @throws DatabaseUnavailableError when it cannot be opened; the next call tries again.
 */
export const getDatabase = async (): Promise<Database> => {
  holder.promise ??= openConfiguredDatabase().catch((error: unknown) => {
    holder.promise = undefined;
    logger.error("database open failed", {}, error);
    throw new DatabaseUnavailableError("The database could not be opened");
  });
  return holder.promise;
};

/**
 * Replaces the process-wide database (tests) or clears it.
 *
 * @param database - The database to use, or `null` to open the configured one again on next use.
 */
export const setDatabase = (database: Database | null): void => {
  holder.promise = database ? Promise.resolve(database) : undefined;
};

/**
 * Tells whether an error means the database is unreachable (Postgres classes 08 and 57P0x, or a
 * failed open).
 *
 * @param error - A thrown value.
 * @returns True for connection-level failures.
 */
export const isDatabaseUnavailable = (error: unknown): boolean => {
  if (error instanceof DatabaseUnavailableError) return true;
  const code = (error as { code?: unknown } | null)?.code;
  return (
    typeof code === "string" &&
    (code.startsWith("08") ||
      /^57P0[1-3]$/.test(code) ||
      code === "ECONNREFUSED")
  );
};

/**
 * Tells whether an error is a Postgres unique violation.
 *
 * @param error - A thrown value (Drizzle wraps driver errors in `cause`).
 * @returns True for SQLSTATE 23505.
 */
export const isUniqueViolation = (error: unknown): boolean => {
  const candidate = error as {
    code?: unknown;
    cause?: { code?: unknown };
  } | null;
  return candidate?.code === "23505" || candidate?.cause?.code === "23505";
};

export { schema };
