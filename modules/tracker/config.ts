/**
 * The tracker's config: idle threshold, tick, interval length, flush timing, batch size.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawConfig from "@/modules/tracker/config.yaml";

/** Validated `config.yaml`. */
export const TRACKER_CONFIG = parseConfig(
  z
    .object({
      idleMs: z.number().int().positive(),
      tickMs: z.number().int().positive(),
      maxIntervalMs: z.number().int().positive(),
      flushMs: z.number().int().positive(),
      batchSize: z.number().int().min(1).max(200),
    })
    .strict(),
  rawConfig,
  "modules/tracker/config.yaml",
);

/** The config's shape. */
export type TrackerConfig = typeof TRACKER_CONFIG;
