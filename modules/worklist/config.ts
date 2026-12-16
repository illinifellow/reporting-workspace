/**
 * Worklist configuration: `modules/worklist/config.yaml` parsed and validated once.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawWorklistConfig from "@/modules/worklist/config.yaml";

/** Statuses of a case. */
export const CASE_STATUSES = ["unread", "draft", "on_hold", "signed"] as const;

/** Columns the list can be sorted by. */
export const SORT_KEYS = [
  "patientName",
  "ageYears",
  "region",
  "studyDate",
  "priorsCount",
  "status",
  "updatedAt",
] as const;

/** A sort column. */
export type SortKey = (typeof SORT_KEYS)[number];

/** The validated configuration. */
export const WORKLIST_CONFIG = parseConfig(
  z
    .object({
      tabs: z
        .array(
          z
            .object({
              id: z.enum(["today", "drafts", "hold", "signed"]),
              statuses: z.array(z.enum(CASE_STATUSES)).min(1),
            })
            .strict(),
        )
        .min(1),
      tableMinWidth: z.number().int().positive(),
      refreshMs: z.number().int().positive(),
      clockTickMs: z.number().int().positive(),
      pageSize: z.number().int().min(1).max(50),
      preloadPx: z.number().int().min(0),
      searchDelayMs: z.number().int().min(0),
      editedShownFor: z.array(z.enum(CASE_STATUSES)),
      defaultSort: z
        .object({
          key: z.enum(SORT_KEYS),
          direction: z.enum(["asc", "desc"]),
        })
        .strict(),
    })
    .strict(),
  rawWorklistConfig,
  "modules/worklist/config.yaml",
);

/** A tab id. */
export type WorklistTab = (typeof WORKLIST_CONFIG.tabs)[number]["id"];
