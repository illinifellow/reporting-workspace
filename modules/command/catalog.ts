/**
 * The command catalogue: every module's commands in one lookup.
 *
 * A module exports its descriptors from its own `commands.ts`; this file names each module's family
 * once, like the store registry lists slices, and `palette.yaml` orders the families. The catalogue
 * is static, so the palette, the keyboard
 * layer, Settings → Shortcuts and the voice planner all read the same list.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawPaletteConfig from "@/modules/command/palette.yaml";
import type { CommandDescriptor } from "@/modules/command/types";
import { VIEWER_COMMANDS } from "@/modules/ohifext/commands";
import { PATIENT_COMMANDS } from "@/modules/patient/commands";
import { REPORT_COMMANDS } from "@/modules/report/commands";
import { SETTINGS_COMMANDS } from "@/modules/settings/commands";
import { STATS_COMMANDS } from "@/modules/stats/commands";
import { UIMAP_COMMANDS } from "@/modules/uimap/commands";
import { WORKLIST_COMMANDS } from "@/modules/worklist/commands";
import { VOICE_COMMANDS } from "@/modules/voice/commands";
import { WORKSTATION_COMMANDS } from "@/modules/workstation/commands";

/** Each module's commands, by the family name `palette.yaml` orders. */
const FAMILIES = {
  workstation: WORKSTATION_COMMANDS,
  worklist: WORKLIST_COMMANDS,
  patient: PATIENT_COMMANDS,
  report: REPORT_COMMANDS,
  viewer: VIEWER_COMMANDS,
  voice: VOICE_COMMANDS,
  settings: SETTINGS_COMMANDS,
  stats: STATS_COMMANDS,
  ui: UIMAP_COMMANDS,
} as const satisfies Record<string, readonly CommandDescriptor[]>;

type Family = keyof typeof FAMILIES;

const FAMILY_NAMES = Object.keys(FAMILIES) as [Family, ...Family[]];

/** The families in palette order, each once. */
const PALETTE_CONFIG = parseConfig(
  z
    .object({
      families: z
        .array(z.enum(FAMILY_NAMES))
        .refine(
          (families) =>
            families.length === FAMILY_NAMES.length &&
            new Set(families).size === families.length,
          "every family once",
        ),
    })
    .strict(),
  rawPaletteConfig,
  "modules/command/palette.yaml",
);

/** Every command, in palette order. */
export const COMMANDS: readonly CommandDescriptor[] =
  PALETTE_CONFIG.families.flatMap((family) => FAMILIES[family]);

const BY_ID = new Map(COMMANDS.map((command) => [command.id, command]));

if (BY_ID.size !== COMMANDS.length)
  throw new Error("Command ids must be unique across modules");

/**
 * Finds a command.
 *
 * @param id - Command id.
 * @returns The descriptor, or `undefined` for an unknown id.
 */
export const findCommand = (id: string): CommandDescriptor | undefined =>
  BY_ID.get(id);
