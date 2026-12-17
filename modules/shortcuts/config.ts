/**
 * Shortcuts configuration: `modules/shortcuts/config.yaml` parsed and validated once.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawShortcutsConfig from "@/modules/shortcuts/config.yaml";

/** A leader letter. */
const LETTER_SCHEMA = z.string().regex(/^[A-Z]$/);

/** The validated configuration. */
export const SHORTCUTS_CONFIG = parseConfig(
  z
    .object({
      leader: z
        .object({
          code: z.string().min(1),
          label: z.string().min(1),
          holdMs: z.number().int().positive(),
        })
        .strict(),
      areas: z
        .array(
          z
            .object({
              letter: LETTER_SCHEMA,
              area: z.enum([
                "worklist",
                "viewer",
                "report",
                "dock",
                "profile",
                "settings",
              ]),
            })
            .strict(),
        )
        .min(1),
      dismissChords: z.array(z.string().min(1)),
      reserved: z.array(z.string()),
      reservedPrefixesOutsideMac: z.array(z.string()),
      gestures: z.array(
        z
          .object({
            command: z.string().min(1),
            modifier: z.enum(["Alt", "Shift"]),
          })
          .strict(),
      ),
      keyboard: z
        .object({
          rows: z.array(z.array(z.string().min(1)).min(1)).min(1),
          caps: z.record(z.string(), z.string().min(1)),
        })
        .strict(),
      bindings: z.array(
        z
          .object({
            command: z.string().min(1),
            chord: z.string().min(1).optional(),
            leader: LETTER_SCHEMA.optional(),
          })
          .strict(),
      ),
    })
    .strict(),
  rawShortcutsConfig,
  "modules/shortcuts/config.yaml",
);
