/**
 * The demo reset: the whole dataset back to its initial state in one transaction.
 *
 * Work data is deleted and the cases, statuses and reports are copied back from `seed_*`
 * ({@link restoreWorkingFromSeed}), the statistics become the generated six-month history again
 * (never empty), the user's settings are cleared only when asked, and `meta.dataset_epoch` grows so
 * every write still carrying the old epoch is refused. Key image files and DICOM stay in storage.
 */
import { eq, sql } from "drizzle-orm";
import type { Database } from "@/server/db";
import { meta, userState } from "@/server/db/schema";
import { restoreWorkingFromSeed } from "@/server/demo/seed";

/**
 * Resets the demo dataset.
 *
 * @param database - Database.
 * @param userId - Session user (whose settings `resetSettings` clears).
 * @param options - `resetSettings`: also delete every `user_state` key of the user.
 * @param now - Current time (anchors the regenerated history).
 * @returns The new dataset epoch.
 */
export const resetDemo = (
  database: Database,
  userId: string,
  options: { resetSettings: boolean },
  now: Date,
): Promise<{ datasetEpoch: number }> =>
  database.transaction(async (transaction) => {
    await restoreWorkingFromSeed(transaction, now);
    if (options.resetSettings)
      await transaction.delete(userState).where(eq(userState.userId, userId));
    const [row] = await transaction
      .update(meta)
      .set({ datasetEpoch: sql`${meta.datasetEpoch} + 1`, updatedAt: now })
      .where(eq(meta.id, 1))
      .returning({ datasetEpoch: meta.datasetEpoch });
    return { datasetEpoch: row.datasetEpoch };
  });
