/**
 * @file The notices module's config: display time, fade time and how many notices stand at once.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawNoticesConfig from "@/modules/notices/config.yaml";

/** Validated `config.yaml`. */
export const NOTICES_CONFIG = parseConfig(
  z
    .object({
      shownMs: z.number().int().positive(),
      longestMs: z.number().int().positive(),
      fadeMs: z.number().int().nonnegative(),
      maxShown: z.number().int().positive(),
    })
    .strict(),
  rawNoticesConfig,
  "modules/notices/config.yaml",
);
