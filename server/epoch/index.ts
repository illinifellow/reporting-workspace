/**
 * The dataset epoch: a number in `meta` that grows on every demo reset.
 *
 * Every write made against an older dataset is refused with 409 DATASET_EPOCH_STALE, so a tab
 * that loaded data before a reset cannot write its stale queue into the fresh dataset. The route
 * layer checks the `X-Dataset-Epoch` header of every mutation; report writes also carry the epoch
 * in their body.
 */
import { eq } from "drizzle-orm";
import { ERROR_CODES } from "@/modules/error/codes";
import type { Database } from "@/server/db";
import { meta } from "@/server/db/schema";
import { ApiError } from "@/server/http/errors";

/** Header a client sends with the epoch it loaded. */
export const EPOCH_HEADER = "x-dataset-epoch";

/**
 * Reads the current dataset epoch.
 *
 * @param database - Database or transaction.
 * @returns The epoch (1 when the `meta` row is missing).
 */
export const readDatasetEpoch = async (database: Database): Promise<number> => {
  const [row] = await database
    .select({ epoch: meta.datasetEpoch })
    .from(meta)
    .where(eq(meta.id, 1));
  return row?.epoch ?? 1;
};

/**
 * Refuses a write made against another dataset.
 *
 * @param database - Database or transaction.
 * @param epoch - Epoch the client loaded.
 * @throws ApiError 409 DATASET_EPOCH_STALE with `datasetEpoch`, the current epoch.
 */
export const assertEpoch = async (
  database: Database,
  epoch: number,
): Promise<void> => {
  const current = await readDatasetEpoch(database);
  if (epoch !== current)
    throw new ApiError(
      409,
      ERROR_CODES.DATASET_EPOCH_STALE,
      "Dataset was reset since it was loaded",
      { extra: { datasetEpoch: current } },
    );
};

/**
 * Parses the `X-Dataset-Epoch` header.
 *
 * @param value - Raw header value.
 * @returns The epoch, or `null` when the header is absent.
 * @throws ApiError 422 VALIDATION_FAILED when present but not a positive integer.
 */
export const readEpochHeader = (
  value: string | string[] | undefined,
): number | null => {
  if (value === undefined) return null;
  const text = Array.isArray(value) ? value[0] : value;
  if (!/^[1-9]\d{0,9}$/.test(text ?? ""))
    throw new ApiError(
      422,
      ERROR_CODES.VALIDATION_FAILED,
      "X-Dataset-Epoch is not a positive integer",
      { issues: [{ path: "headers.x-dataset-epoch", code: "invalid_type" }] },
    );
  return Number(text);
};
