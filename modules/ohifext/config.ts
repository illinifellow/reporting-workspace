/**
 * Validated config of the workspace's OHIF extension (`modules/ohifext/config.yaml`).
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawOhifextConfig from "@/modules/ohifext/config.yaml";

/** The extension's config: level labels, key image capture, hanging, the corner text. */
export const OHIFEXT_CONFIG = parseConfig(
  z
    .object({
      levels: z
        .object({
          maxPlaneDistanceMm: z.number().positive(),
          mergeDistancePx: z.number().nonnegative(),
          fontSizePx: z.number().positive(),
          fontWeight: z.number().int().min(100).max(900),
          markerRadiusPx: z.number().positive(),
          labelOffsetPx: z.number().nonnegative(),
          haloWidthPx: z.number().nonnegative(),
        })
        .strict(),
      capture: z
        .object({
          quality: z.number().min(0).max(1),
          renderTimeoutMs: z.number().int().positive(),
          annotationTimeoutMs: z.number().int().nonnegative(),
          midlineToleranceMm: z.number().nonnegative(),
          levelMaxDistanceMm: z.number().positive(),
          dragPreviewPx: z.number().int().positive(),
        })
        .strict(),
      hangingSettleMs: z.number().int().nonnegative(),
      viewport: z
        .object({
          sliceScrollbar: z.enum(["legacy", "progress"]),
          topLeftActions: z.array(z.string().min(1)),
          windowLevelText: z.boolean(),
          advancedLayouts: z.boolean(),
          undoRedo: z.boolean(),
        })
        .strict(),
      viewTools: z
        .object({
          compare: z
            .object({
              id: z.string().regex(/^[A-Za-z]+$/),
              icon: z.string().min(1),
            })
            .strict(),
          link: z
            .object({
              id: z.string().regex(/^[A-Za-z]+$/),
              icon: z.string().min(1),
              iconLinked: z.string().min(1),
            })
            .strict(),
        })
        .strict(),
      keyImageButton: z
        .object({
          id: z.string().regex(/^[A-Za-z]+$/),
          icon: z.string().min(1),
          section: z.string().min(1),
          uiType: z.string().min(1),
        })
        .strict(),
      cornerText: z
        .object({
          lines: z
            .array(
              z
                .object({
                  id: z.string().min(1),
                  attribute: z.string().regex(/^[A-Za-z]+$/),
                  label: z.string(),
                  title: z.string().min(1),
                })
                .strict(),
            )
            .min(1),
          patient: z
            .object({ id: z.string().min(1), title: z.string().min(1) })
            .strict(),
          words: z
            .object({
              sexMale: z.string().min(1),
              sexFemale: z.string().min(1),
              sexOther: z.string().min(1),
              ageYears: z.string().includes("{value}"),
              ageMonths: z.string().includes("{value}"),
              ageWeeks: z.string().includes("{value}"),
              ageDays: z.string().includes("{value}"),
            })
            .strict(),
        })
        .strict(),
    })
    .strict(),
  rawOhifextConfig,
  "modules/ohifext/config.yaml",
);
