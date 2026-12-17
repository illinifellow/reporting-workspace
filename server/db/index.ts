/**
 * Database access: one Drizzle instance over one of two drivers.
 *
 * - `DATABASE_URL` set → Neon Postgres through `@neondatabase/serverless` (WebSocket pool, so
 *   interactive transactions work). Its tables are brought in line with the schema before deployment
 *   (`yarn db:schema`).
 * - `DATABASE_URL` unset → embedded Postgres (PGlite) in `database.pgliteDataDir`; the schema is
 *   applied on first use, and an empty demo snapshot is filled with generated phantom cases when
 *   `database.seedPhantomWhenEmpty` is on.
 *
 * `database.schemaApply` picks how the schema is applied: `push` (the difference between the live
 * database and `schema.ts`, applied directly) or `migrate` (the SQL files in `MIGRATIONS_FOLDER`).
 *
 * Both drivers expose the same `Database` type, so services never know which one runs. Tests swap
 * in an in-memory instance with {@link setDatabase}.
 */
import { mkdir } from "node:fs/promises";
import { sql } from "drizzle-orm";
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

/**
 * Tells whether `database` has no tables of its own yet.
 *
 * @param database - An open database.
 * @returns `true` when the `public` schema holds no table.
 */
const isEmptyDatabase = async (
  database: PgDatabase<PgQueryResultHKT>,
): Promise<boolean> => {
  const result = await database.execute(
    sql`select count(*)::int as tables from information_schema.tables where table_schema = 'public'`,
  );
  return (result as { rows: { tables: number }[] }).rows[0].tables === 0;
};

/**
 * Brings the tables of `database` in line with `schema.ts`, the way `database.schemaApply` says,
 * then makes sure the single `meta` row exists.
 *
 * - `push`: the schema as last applied is kept as a drizzle-kit snapshot in
 *   `drizzle.schema_snapshot` (bookkeeping outside the app's tables, like drizzle's migration
 *   journal). drizzle-kit diffs it against `schema.ts` and the statements run in one transaction
 *   with the new snapshot; an empty database diffs against nothing, so its tables are created
 *   straight from the schema. No live introspection and no process exit: a diff drizzle-kit
 *   cannot settle alone (a table or column both dropped and added: a rename?) asks on a terminal
 *   and fails without one, and any failure is thrown to the caller. Changes that lose data (a
 *   dropped or retyped column) are applied as they are.
 * - `migrate`: drizzle runs the SQL migrations of {@link MIGRATIONS_FOLDER} not yet applied.
 *
 * @param database - An open database (PGlite or Neon) without the typed schema: the tools only run
 *   SQL on it.
 * @param runMigrations - The driver's migrator, used in `migrate` mode.
 * @throws Error when the database has tables but no applied snapshot (made before this mechanism:
 *   recreate it), or when a statement or the diff fails.
 */
export const applySchema = async (
  database: PgDatabase<PgQueryResultHKT>,
  runMigrations: (config: { migrationsFolder: string }) => Promise<void>,
): Promise<void> => {
  if (SERVER_CONFIG.database.schemaApply === "migrate")
    await runMigrations({ migrationsFolder: MIGRATIONS_FOLDER });
  else {
    const { generateDrizzleJson, generateMigration } =
      await import("drizzle-kit/api");
    await database.execute(sql`create schema if not exists drizzle`);
    await database.execute(
      sql`create table if not exists drizzle.schema_snapshot (id smallint primary key, snapshot jsonb not null, applied_at timestamptz not null default now())`,
    );
    const stored = await database.execute(
      sql`select snapshot from drizzle.schema_snapshot where id = 1`,
    );
    const [row] = (stored as { rows: { snapshot: unknown }[] }).rows;
    if (!row && !(await isEmptyDatabase(database)))
      throw new Error(
        "applySchema: the database has tables but no drizzle.schema_snapshot row; recreate it so the schema can be applied",
      );
    const previous = row
      ? (row.snapshot as ReturnType<typeof generateDrizzleJson>)
      : generateDrizzleJson({});
    const current = generateDrizzleJson(schema, previous.id);
    const statements = await generateMigration(previous, current);
    if (statements.length > 0 || !row) {
      await database.transaction(async (transaction) => {
        for (const statement of statements)
          await transaction.execute(sql.raw(statement));
        await transaction.execute(
          sql`insert into drizzle.schema_snapshot (id, snapshot) values (1, ${JSON.stringify(current)}::jsonb) on conflict (id) do update set snapshot = excluded.snapshot, applied_at = now()`,
        );
      });
      logger.info("schema applied", { statements: statements.length });
    }
  }
  await database
    .insert(schema.meta)
    .values({ id: 1 })
    .onConflictDoNothing({ target: schema.meta.id });
};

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
 * Opens an embedded PGlite database and applies the schema ({@link applySchema}).
 *
 * @param dataDir - Folder of the data files, or `undefined` for an in-memory database.
 * @returns The database, its tables in line with the schema, and a function closing it.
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
  const untyped = drizzle({ client });
  await applySchema(untyped, (config) => migrate(untyped, config));
  const database = drizzle({ client, schema });
  return { database, close: () => client.close() };
};

/**
 * Opens the Neon pool for `connectionString`.
 *
 * @param connectionString - Postgres URL.
 * @returns The database (its schema is applied before deployment by `yarn db:schema`).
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
