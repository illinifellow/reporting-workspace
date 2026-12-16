/**
 * The command catalogue: every module's commands in one lookup.
 *
 * A module exports its descriptors from its own `commands.ts`; this file lists the modules once,
 * like the store registry lists slices. The catalogue is static, so the palette, the keyboard
 * layer, Settings → Shortcuts and (later) the voice planner all read the same list.
 */
import type { CommandDescriptor } from "@/modules/command/types";
import { VIEWER_COMMANDS } from "@/modules/ohifext/commands";
import { PATIENT_COMMANDS } from "@/modules/patient/commands";
import { REPORT_COMMANDS } from "@/modules/report/commands";
import { SETTINGS_COMMANDS } from "@/modules/settings/commands";
import { WORKLIST_COMMANDS } from "@/modules/worklist/commands";
import { WORKSTATION_COMMANDS } from "@/modules/workstation/commands";

/** Every command, in palette order. */
export const COMMANDS: readonly CommandDescriptor[] = [
  ...WORKSTATION_COMMANDS,
  ...WORKLIST_COMMANDS,
  ...PATIENT_COMMANDS,
  ...VIEWER_COMMANDS,
  ...REPORT_COMMANDS,
  ...SETTINGS_COMMANDS,
];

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
