/**
 * The theme flip glyph: the sun where the surface around it is dark, the moon where it is light, so
 * it always names the theme a press switches to. Both glyphs are drawn and the surface's theme
 * shows one (`--darkOnlyDisplay` / `--lightOnlyDisplay`, declared per theme in `pages/styles.scss`),
 * so inside a pane shown in a theme of its own it follows that pane, with no state of its own.
 * The pair is the one the author's site uses for its theme switch.
 */
import type { SVGProps } from "react";
import { MdLightMode, MdNightlight } from "react-icons/md";
import styles from "@/modules/theme/flipglyph/index.module.scss";

/**
 * @param props.className - The class the host sizes the glyph box with (a button's icon class).
 * @param props.aria-hidden - Passed to the box; the glyph is always decorative beside a label.
 * @param props.data-held - A button's busy mark, passed to the box so it cross-fades as an icon.
 * @returns A glyph box holding the sun and the moon, one shown.
 */
export const ThemeFlipGlyph = ({
  className,
  ...rest
}: SVGProps<SVGSVGElement> & { "data-held"?: boolean }) => (
  <span
    className={[styles.flipglyph, className].filter(Boolean).join(" ")}
    aria-hidden={"true"}
    data-held={rest["data-held"]}
  >
    <MdLightMode className={styles.sun} focusable={"false"} />
    <MdNightlight className={styles.moon} focusable={"false"} />
  </span>
);

export default ThemeFlipGlyph;
