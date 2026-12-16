/**
 * Worklist configuration: `modules/worklist/config.yaml` parsed and validated once.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawWorklistConfig from "@/modules/worklist/config.yaml";

/** Statuses of a case. */
export const CASE_STATUSES = ["unread", "draft", "on_hold", "signed"] as const;

/** The table's columns; each sorts the list by its value. */
export const SORT_KEYS = [
  "patientName",
  "ageYears",
  "region",
  "studyDate",
  "priorsCount",
  "status",
  "updatedAt",
  "accession",
  "description",
  "receivedAt",
  "waiting",
  "keyImagesCount",
] as const;

/** A sort column, also the id of the table column showing it. */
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
              accent: z.enum(["neutral", "progress", "info", "success"]),
            })
            .strict(),
        )
        .min(1),
      columns: z
        .array(
          z
            .object({
              id: z.enum(SORT_KEYS),
              width: z.number().int().positive().optional(),
              minWidth: z.number().int().positive().optional(),
              visible: z.boolean(),
              fixed: z.boolean().optional(),
            })
            .strict()
            .refine(
              (column) =>
                (column.width === undefined) !==
                (column.minWidth === undefined),
              "a column has either a width or a minWidth",
            ),
        )
        .refine(
          (columns) =>
            columns.length === SORT_KEYS.length &&
            new Set(columns.map((column) => column.id)).size ===
              SORT_KEYS.length,
          "every column is declared once",
        ),
      refreshMs: z.number().int().positive(),
      clockTickMs: z.number().int().positive(),
      pageSize: z.number().int().min(1).max(50),
      preloadPx: z.number().int().min(0),
      searchDelayMs: z.number().int().min(0),
      editedShownFor: z.array(z.enum(CASE_STATUSES)),
      waitingShownFor: z.array(z.enum(CASE_STATUSES)),
      waitingTickMs: z.number().int().positive(),
      copiedMs: z.number().int().positive(),
      sentenceCase: z
        .object({
          fromLength: z.number().int().min(0),
          keepWords: z.array(z.string().min(1)),
        })
        .strict(),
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

/** A declared column. */
export type WorklistColumn = (typeof WORKLIST_CONFIG.columns)[number];

/** The table's columns in their declared order. */
export const COLUMN_ORDER: readonly SortKey[] = WORKLIST_CONFIG.columns.map(
  (column) => column.id,
);

/** The declared columns by id. */
export const WORKLIST_COLUMNS = Object.fromEntries(
  WORKLIST_CONFIG.columns.map((column) => [column.id, column]),
) as Record<SortKey, WorklistColumn>;

/** A tab id. */
export type WorklistTab = (typeof WORKLIST_CONFIG.tabs)[number]["id"];
