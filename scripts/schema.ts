/**
 * Brings a database in line with `server/db/schema.ts` the way `database.schemaApply` in
 * `server/config.yaml` says (`push` applies the difference directly, `migrate` runs the SQL
 * migrations), then makes sure the `meta` row exists.
 *
 * Usage (from the repository root):
 *   yarn db:schema                 the Neon database named by `DATABASE_URL` (also run by `yarn build`)
 *   yarn db:schema --pglite <dir>  an embedded database folder that no other process holds open
 *
 * Without `DATABASE_URL` or `--pglite` there is nothing to do. Exits non-zero
 * when applying fails.
 */
import { applySchema } from "@/server/db";

/**
 * Applies the schema to the embedded database in `dataDir`.
 *
 * @param dataDir - Folder of the PGlite data files.
 */
const applyToPglite = async (dataDir: string) => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const client = new PGlite(dataDir);
  try {
    const database = drizzle({ client });
    await applySchema(database, (config) => migrate(database, config));
  } finally {
    await client.close();
  }
};

/**
 * Applies the schema to the Neon database at `connectionString`.
 *
 * @param connectionString - Postgres URL.
 */
const applyToNeon = async (connectionString: string) => {
  const { Pool } = await import("@neondatabase/serverless");
  const { drizzle } = await import("drizzle-orm/neon-serverless");
  const { migrate } = await import("drizzle-orm/neon-serverless/migrator");
  const pool = new Pool({ connectionString });
  try {
    const database = drizzle({ client: pool });
    await applySchema(database, (config) => migrate(database, config));
  } finally {
    await pool.end();
  }
};

const main = async () => {
  const pgliteIndex = process.argv.indexOf("--pglite");
  if (pgliteIndex !== -1) {
    const dataDir = process.argv[pgliteIndex + 1];
    if (!dataDir) throw new Error("--pglite needs a folder");
    await applyToPglite(dataDir);
  } else if (process.env.DATABASE_URL)
    await applyToNeon(process.env.DATABASE_URL);
  else {
    console.info(
      "DATABASE_URL is not set: the embedded database applies the schema itself on first use.",
    );
    return;
  }
  console.info("Schema applied.");
};

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error("Applying the schema failed:", error);
    process.exit(1);
  },
);
