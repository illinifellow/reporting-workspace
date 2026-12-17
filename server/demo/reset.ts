/**
 * The demo reset: the whole dataset back to its initial state in one transaction.
 *
 * Work data is deleted and the cases, statuses and reports are copied back from `seed_*`
 * ({@link restoreWorkingFromSeed}), the statistics become the generated six-month history again
 * (never empty), every user's settings are cleared when asked (the app's reset always asks), and
 * `meta.dataset_epoch` grows so
 * every write still carrying the old epoch is refused. Once the transaction commits, the key image
 * files no row points at any more are deleted from storage; DICOM files stay.
 */
import { eq, sql } from "drizzle-orm";
import { logger } from "@/modules/logger";
import type { Database } from "@/server/db";
import { keyImages, meta, userState } from "@/server/db/schema";
import { restoreWorkingFromSeed } from "@/server/demo/seed";
import { KEY_IMAGE_STORAGE_PREFIX } from "@/server/keyimages/service";
import { getStorage } from "@/server/storage";

/**
 * Deletes every key image file in storage that no `key_images` row references. A file stored by an
 * upload that landed after the reset keeps its row and stays. Failures are logged, never thrown: the
 * reset has already committed, and a leftover file only takes space.
 *
 * @param database - Database.
 * @returns How many files were deleted and how many deletions failed.
 */
export const deleteOrphanKeyImageFiles = async (
  database: Database,
): Promise<{ deleted: number; failed: number }> => {
  const storage = getStorage();
  let keys: string[];
  try {
    keys = await storage.list(KEY_IMAGE_STORAGE_PREFIX);
  } catch (error) {
    logger.error("demo reset: listing key image files failed", {}, error);
    return { deleted: 0, failed: 0 };
  }
  const referenced = new Set(
    (
      await database
        .select({ storageKey: keyImages.storageKey })
        .from(keyImages)
    ).map((row) => row.storageKey),
  );
  let deleted = 0;
  let failed = 0;
  for (const key of keys) {
    if (!key.startsWith(`${KEY_IMAGE_STORAGE_PREFIX}/`) || referenced.has(key))
      continue;
    try {
      await storage.delete(key);
      deleted += 1;
    } catch (error) {
      failed += 1;
      logger.error(
        "demo reset: deleting a key image file failed",
        { key },
        error,
      );
    }
  }
  return { deleted, failed };
};

/**
 * Resets the demo dataset, then deletes the key image files it orphaned.
 *
 * @param database - Database.
 * @param _userId - Session user (who asked for the reset).
 * @param options - `resetSettings`: also delete every user's `user_state` (layout, preferences).
 * @param now - Current time (anchors the regenerated history).
 * @returns The new dataset epoch.
 */
export const resetDemo = async (
  database: Database,
  _userId: string,
  options: { resetSettings: boolean },
  now: Date,
): Promise<{ datasetEpoch: number }> => {
  const result = await database.transaction(async (transaction) => {
    await restoreWorkingFromSeed(transaction, now);
    if (options.resetSettings) await transaction.delete(userState);
    const [row] = await transaction
      .update(meta)
      .set({ datasetEpoch: sql`${meta.datasetEpoch} + 1`, updatedAt: now })
      .where(eq(meta.id, 1))
      .returning({ datasetEpoch: meta.datasetEpoch });
    return { datasetEpoch: row.datasetEpoch };
  });
  await deleteOrphanKeyImageFiles(database);
  return result;
};
