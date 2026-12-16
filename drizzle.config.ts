/**
 * drizzle-kit configuration: generates SQL migrations from `server/db/schema.ts` into
 * `server/db/migrations` (`yarn db:generate`). Generation needs no database connection.
 */
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./server/db/schema.ts",
  out: "./server/db/migrations",
});
