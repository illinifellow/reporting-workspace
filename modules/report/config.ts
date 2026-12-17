/**
 * The report module's config: autosave timings, toolbar layout, heading levels, highlight kinds,
 * bionic reading, the one-editing-tab lock.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawReportConfig from "@/modules/report/config.yaml";
import { STRIP_ROW_IDS } from "@/modules/report/stripStack";

/** Validated `config.yaml`. */
export const REPORT_CONFIG = parseConfig(
  z
    .object({
      autosave: z
        .object({
          changeDebounceMs: z.number().int().positive(),
          draftWriteDebounceMs: z.number().int().positive(),
          savedStripMs: z.number().int().positive(),
        })
        .strict(),
      headings: z
        .object({
          section: z.number().int().min(1).max(6),
          subsection: z.number().int().min(1).max(6),
        })
        .strict(),
      keyImageSection: z.string().min(1),
      toolbar: z
        .array(
          z
            .object({
              commands: z.array(z.string().min(1)).min(1),
              foldRank: z.number().int().positive().optional(),
              pinned: z.literal(true).optional(),
            })
            .strict()
            .refine(({ foldRank, pinned }) => !pinned !== !foldRank, {
              message: "a toolbar group is either pinned or has a foldRank",
            }),
        )
        .min(1),
      highlights: z.record(
        z.string(),
        z
          .object({
            className: z.string().min(1),
            fadeMs: z.number().int().nonnegative(),
          })
          .strict(),
      ),
      sketchSections: z.array(z.number().int().positive()).min(1),
      footerHelpers: z.array(z.string().min(1)).min(1),
      stripOrder: z.array(z.enum(STRIP_ROW_IDS)).min(1),
      timings: z
        .object({
          stripTransientMs: z.number().int().positive(),
          captureTimeoutMs: z.number().int().positive(),
          signFlushTimeoutMs: z.number().int().positive(),
          signFlushPollMs: z.number().int().positive(),
          autoNextDelayMs: z.number().int().nonnegative(),
          reopenGuardMs: z.number().int().nonnegative(),
          highlightHoverMs: z.number().int().nonnegative(),
        })
        .strict(),
      historySketchRows: z.number().int().positive(),
      caseLock: z
        .object({
          namePrefix: z.string().min(1),
          reclaimAfterReload: z.boolean(),
          remountGraceMs: z.number().int().nonnegative(),
          popOutHandoffMs: z.number().int().positive(),
          holderKeepMs: z.number().int().positive(),
        })
        .strict(),
      autoCheck: z
        .object({
          enabled: z.boolean(),
          idleMs: z.number().int().positive(),
          backoffMs: z.number().int().positive(),
        })
        .strict(),
      bionic: z
        .object({
          headShare: z.number().gt(0).lt(1),
          shortWord: z.number().int().positive(),
        })
        .strict(),
    })
    .strict(),
  rawReportConfig,
  "modules/report/config.yaml",
);

/** One highlight kind's name. */
export type HighlightKind = keyof typeof REPORT_CONFIG.highlights & string;
