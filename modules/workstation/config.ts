/**
 * Workstation configuration: `modules/workstation/config.yaml` parsed and validated once.
 *
 * Panes, the default arrangement, the dock knobs, the narrow-window threshold and the pop-out
 * window size. A mismatch throws at import naming the field.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import type { DockNode, DockTuning } from "@/modules/dock/types";
import rawWorkstationConfig from "@/modules/workstation/config.yaml";

/** A dock tree node as the YAML spells it. */
const DOCK_NODE_SCHEMA: z.ZodType<DockNode> = z.lazy(() =>
  z.union([
    z
      .object({
        kind: z.literal("leaf"),
        id: z.string().min(1),
        panels: z.array(z.string()).length(1),
        activePanel: z.string(),
        size: z.number().positive().optional(),
        collapsed: z.boolean().optional(),
      })
      .strict(),
    z
      .object({
        kind: z.literal("split"),
        id: z.string().min(1),
        direction: z.enum(["row", "col"]),
        children: z.array(DOCK_NODE_SCHEMA).min(1),
        size: z.number().positive().optional(),
      })
      .strict(),
  ]),
);

/** The validated configuration. */
export const WORKSTATION_CONFIG = parseConfig(
  z
    .object({
      panes: z
        .array(
          z
            .object({
              id: z.enum(["worklist", "viewer", "report", "voice"]),
              chrome: z.enum(["pane", "none"]),
              variant: z.string().optional(),
              min: z.number().int().positive(),
              minHeight: z.number().int().positive(),
              closed: z.boolean().optional(),
            })
            .strict(),
        )
        .min(1),
      defaultLayout: DOCK_NODE_SCHEMA,
      dock: z
        .object({
          floor: z.number().positive().max(0.5),
          slack: z.number().nonnegative(),
          edge: z.number().positive(),
          double: z.number().positive(),
          announce: z.number().nonnegative(),
          snap: z.number().nonnegative(),
          snapShares: z.array(z.number().gt(0).lt(1)),
        })
        .strict() satisfies z.ZodType<DockTuning>,
      narrowWidth: z.number().int().positive(),
      popout: z
        .object({
          width: z.number().int().positive(),
          height: z.number().int().positive(),
        })
        .strict(),
      saveDelayMs: z.number().int().nonnegative(),
    })
    .strict(),
  rawWorkstationConfig,
  "modules/workstation/config.yaml",
);

/** Workstation configuration type. */
export type WorkstationConfig = typeof WORKSTATION_CONFIG;
