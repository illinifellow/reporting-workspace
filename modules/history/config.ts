/**
 * The history module's config: the session gap and the page size.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawConfig from "@/modules/history/config.yaml";

/** Validated `config.yaml`. */
export const HISTORY_CONFIG = parseConfig(
  z
    .object({
      sessionGapMinutes: z.number().positive(),
      pageSize: z.number().int().min(1).max(200),
    })
    .strict(),
  rawConfig,
  "modules/history/config.yaml",
);
