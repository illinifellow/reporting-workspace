/**
 * The history module's config: the page size and the pause that starts a new editing sitting.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawConfig from "@/modules/history/config.yaml";

/** Validated `config.yaml`. */
export const HISTORY_CONFIG = parseConfig(
  z
    .object({
      pageSize: z.number().int().min(1).max(200),
      sittingGapMinutes: z.number().int().min(1).max(1440),
    })
    .strict(),
  rawConfig,
  "modules/history/config.yaml",
);
