/**
 * Window family configuration: `modules/winsync/config.yaml` parsed and validated once.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawWinsyncConfig from "@/modules/winsync/config.yaml";

/** The validated configuration. */
export const WINSYNC_CONFIG = parseConfig(
  z
    .object({
      helloGraceMs: z.number().int().positive(),
      forwardTimeoutMs: z.number().int().positive(),
      placementPollMs: z.number().int().positive(),
      placementGrip: z.number().int().positive(),
    })
    .strict(),
  rawWinsyncConfig,
  "modules/winsync/config.yaml",
);
