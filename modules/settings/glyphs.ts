/**
 * Glyphs a settings section may carry, by the name `modules/settings/config.yaml` gives it.
 *
 * The config names a section's icon; this map turns the name into the drawn glyph for the screen's
 * navigation and the section's palette command.
 */
import {
  LuDatabase,
  LuKeyboard,
  LuMic,
  LuMonitor,
  LuScanLine,
  LuUser,
  LuWorkflow,
} from "react-icons/lu";
import type { CommandIcon } from "@/modules/command/types";

/** Section glyphs by config name. */
export const SECTION_GLYPHS = {
  user: LuUser,
  monitor: LuMonitor,
  workflow: LuWorkflow,
  scanLine: LuScanLine,
  keyboard: LuKeyboard,
  mic: LuMic,
  database: LuDatabase,
} as const satisfies Record<string, CommandIcon>;

/** A section glyph name. */
export type SectionGlyph = keyof typeof SECTION_GLYPHS;
