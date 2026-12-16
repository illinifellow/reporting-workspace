/**
 * @file dock/foldIcon — the glyph pair of folding a pane to a strip and back: "–" on an open pane
 * (its header's button, the rail's menu while it is open) folds it, "+" on a folded one (its strip,
 * the rail's menu, the palette entry while it is folded) restores it, so the same act always looks
 * the same and the glyph says what a press will do.
 */
import { LuMinus, LuPlus } from "react-icons/lu";

/** Folds an open pane to a strip. */
export const PaneFoldIcon = LuMinus;

/** Restores a folded pane from its strip. */
export const PaneUnfoldIcon = LuPlus;
