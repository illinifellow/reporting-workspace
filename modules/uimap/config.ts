/**
 * The live screen map's config: control roles, request limits, the words never pressed through the
 * generic actions, scroll and drag steps.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawConfig from "@/modules/uimap/config.yaml";

/** Validated `config.yaml`. */
export const UIMAP_CONFIG = parseConfig(
  z
    .object({
      roles: z.array(z.string().min(1)).min(1),
      maxControls: z.number().int().positive(),
      maxRegions: z.number().int().positive(),
      maxSeams: z.number().int().nonnegative(),
      maxNameChars: z.number().int().positive(),
      unsafeWords: z.array(z.string().min(1)),
      scroll: z
        .object({
          linePx: z.number().positive(),
          page: z.number().positive().max(1),
        })
        .strict(),
      drag: z.object({ steps: z.number().int().positive() }).strict(),
    })
    .strict(),
  rawConfig,
  "modules/uimap/config.yaml",
);
