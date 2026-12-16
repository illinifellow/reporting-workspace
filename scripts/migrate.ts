/**
 * Applies the SQL migrations to the Neon database named by `DATABASE_URL` (run before deployment by
 * `yarn build`, or by hand with `yarn db:migrate`).
 *
 * Without `DATABASE_URL` there is nothing to migrate here: the embedded database migrates itself on
 * first use. Exits non-zero when a migration fails.
 */
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { migrate } from "drizzle-orm/neon-serverless/migrator";
import { MIGRATIONS_FOLDER } from "@/server/db";

const main = async () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.info(
      "DATABASE_URL is not set: the embedded database migrates itself on first use.",
    );
    return;
  }
  const pool = new Pool({ connectionString });
  try {
    await migrate(drizzle({ client: pool }), {
      migrationsFolder: MIGRATIONS_FOLDER,
    });
    console.info("Migrations applied.");
  } finally {
    await pool.end();
  }
};

main().catch((error: unknown) => {
  console.error("Migration failed:", error);
  process.exit(1);
});
