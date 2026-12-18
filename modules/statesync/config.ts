/**
 * @file State sync configuration: `modules/statesync/config.yaml` parsed and validated once.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawStateSyncConfig from "@/modules/statesync/config.yaml";

/** The validated configuration. */
export const STATESYNC_CONFIG = parseConfig(
  z
    .object({
      keys: z.array(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/)).min(1),
      historySize: z.number().int().min(0),
      pullIntervalMs: z.number().int().min(0),
      pullRetries: z.number().int().min(0),
    })
    .strict(),
  rawStateSyncConfig,
  "modules/statesync/config.yaml",
);
