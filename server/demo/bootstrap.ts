/**
 * First-use fill of an empty embedded database with phantom cases.
 *
 * Runs only on the embedded database (no `DATABASE_URL`) and only while `seed_cases` is empty: the
 * phantom files go to storage, the rows to `seed_*`, and the working tables are restored from them.
 * A database holding a snapshot is never touched.
 */
import { count } from "drizzle-orm";
import { logger } from "@/modules/logger";
import type { Database } from "@/server/db";
import { seedCases } from "@/server/db/schema";
import { generatePhantomDataset } from "@/server/demo/phantom";
import { restoreWorkingFromSeed, writeSeedSnapshot } from "@/server/demo/seed";
import { getStorage, type ObjectStorage } from "@/server/storage";

/**
 * Fills an empty snapshot with phantom data.
 *
 * @param database - Database.
 * @param storage - Storage for the DICOMweb files (defaults to the configured one).
 * @returns True when phantom data was written, false when a snapshot already existed.
 */
export const seedPhantomIfEmpty = async (
  database: Database,
  storage: ObjectStorage = getStorage(),
): Promise<boolean> => {
  const [{ seeded }] = await database
    .select({ seeded: count() })
    .from(seedCases);
  if (seeded > 0) return false;
  const { snapshot, files } = generatePhantomDataset();
  for (const file of files)
    await storage.put(file.key, file.bytes, file.contentType);
  await writeSeedSnapshot(database, snapshot);
  await restoreWorkingFromSeed(database);
  logger.info("phantom dataset seeded", {
    cases: snapshot.cases.length,
    files: files.length,
  });
  return true;
};
