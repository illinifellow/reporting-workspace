/**
 * Validated configuration of the patient sheet (see `config.yaml`).
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawPatientConfig from "@/modules/patient/config.yaml";

/** Sections of the sheet. */
export const SECTION_IDS = ["patient", "history", "studies"] as const;

/** A section of the sheet. */
export type SectionId = (typeof SECTION_IDS)[number];

/** Surface id of the sheet, pulsed when `case.info` runs. */
export const PATIENT_SURFACE = "worklist.patient";

/** The validated configuration. */
export const PATIENT_CONFIG = parseConfig(
  z
    .object({
      sections: z
        .array(
          z.object({ id: z.enum(SECTION_IDS), open: z.boolean() }).strict(),
        )
        .min(1),
      shown: z.boolean(),
      settingKey: z.string().min(1),
      copiedMs: z.number().int().positive(),
      sketch: z
        .object({
          facts: z.number().int().positive(),
          studies: z.number().int().positive(),
        })
        .strict(),
    })
    .strict(),
  rawPatientConfig,
  "modules/patient/config.yaml",
);
