/**
 * Status bar configuration: `modules/status/config.yaml` parsed and validated once.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawStatusConfig from "@/modules/status/config.yaml";

/** Slots of the status bar's right side (the status line holds the left). */
export const STATUS_SLOTS = ["glance", "leader", "language", "hint"] as const;

/** A slot of the status bar. */
export type StatusSlot = (typeof STATUS_SLOTS)[number];

/** The validated configuration: every slot once, most important first. */
export const STATUS_CONFIG = parseConfig(
  z
    .object({
      slots: z
        .array(z.enum(STATUS_SLOTS))
        .refine(
          (slots) =>
            slots.length === STATUS_SLOTS.length &&
            new Set(slots).size === slots.length,
          "every slot exactly once",
        ),
      contextSources: z.record(z.string(), z.array(z.string().min(1))),
      historySize: z.number().int().positive(),
      messageHoldMs: z.number().int().positive(),
    })
    .strict(),
  rawStatusConfig,
  "modules/status/config.yaml",
);
