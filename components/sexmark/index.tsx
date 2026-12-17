/**
 * @file sexmark — a patient's sex as a small glyph (♂ for `M`, ♀ for `F`, the DICOM codes), as
 * tall as the text beside it, in a muted blue or pink from the theme. Without a label the code
 * stays in the text for screen readers and copying; with one (`children`) the label follows the
 * glyph. Any other code is shown as its label or letter.
 */
import classnames from "classnames";
import type { ComponentType, ReactNode, SVGProps } from "react";
import { TbMars, TbVenus } from "react-icons/tb";
import styles from "@/components/sexmark/index.module.scss";

/** Glyph per DICOM sex code. */
const GLYPHS: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  M: TbMars,
  F: TbVenus,
};

/** Props of {@link SexMark}. */
export interface SexMarkProps {
  /** DICOM sex code: `M`, `F`, `O` or empty. */
  sex: string;
  /** Extra class from the call site. */
  className?: string;
  /** A visible label after the glyph (e.g. the word "Male"); absent, the code is kept hidden. */
  children?: ReactNode;
}

/**
 * @param props - {@link SexMarkProps}.
 * @returns The glyph with the code as hidden text, or the bare code when it has no glyph.
 */
export const SexMark = ({ sex, className, children }: SexMarkProps) => {
  const code = sex.trim().toUpperCase();
  const Glyph = GLYPHS[code];
  return Glyph ? (
    <span
      className={classnames(styles.sexmark, className)}
      data-sex={code}
      data-hint={sex}
    >
      <Glyph className={styles.glyph} aria-hidden={"true"} />
      {children ?? <span className={styles.code}>{sex}</span>}
    </span>
  ) : (
    <span className={className}>{children ?? sex}</span>
  );
};

export default SexMark;
