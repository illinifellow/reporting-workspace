/**
 * Glyphs a pane may carry, by the name `modules/workstation/config.yaml` gives it.
 *
 * The config names a pane's icon; this map turns the name into the drawn glyph, so the side bar,
 * the palette and a pane's empty state show one icon per pane from one declaration.
 */
import { LuAudioLines, LuFileText, LuImage, LuList } from "react-icons/lu";
import type { CommandIcon } from "@/modules/command/types";

/** Pane glyphs by config name. */
export const PANE_GLYPHS = {
  list: LuList,
  image: LuImage,
  fileText: LuFileText,
  audioLines: LuAudioLines,
} as const satisfies Record<string, CommandIcon>;

/** A pane glyph name. */
export type PaneGlyph = keyof typeof PANE_GLYPHS;
