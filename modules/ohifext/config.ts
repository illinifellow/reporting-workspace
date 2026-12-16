/**
 * Validated config of the workspace's OHIF extension (`modules/ohifext/config.yaml`).
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawOhifextConfig from "@/modules/ohifext/config.yaml";

/** The extension's config: level labels, key image capture, hanging. */
export const OHIFEXT_CONFIG = parseConfig(
  z
    .object({
      levels: z
        .object({
          maxPlaneDistanceMm: z.number().positive(),
          mergeDistancePx: z.number().nonnegative(),
          captureLevelMaxDistanceMm: z.number().positive(),
          midlineToleranceMm: z.number().nonnegative(),
          fontSizePx: z.number().positive(),
          markerRadiusPx: z.number().positive(),
          labelOffsetPx: z.number().nonnegative(),
        })
        .strict(),
      capture: z
        .object({
          quality: z.number().min(0).max(1),
          renderTimeoutMs: z.number().int().positive(),
          annotationTimeoutMs: z.number().int().nonnegative(),
        })
        .strict(),
      hangingSettleMs: z.number().int().nonnegative(),
    })
    .strict(),
  rawOhifextConfig,
  "modules/ohifext/config.yaml",
);
