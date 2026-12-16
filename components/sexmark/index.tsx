/**
 * @file sexmark — a patient's sex as a small glyph (♂ for `M`, ♀ for `F`, the DICOM codes),
 * muted and as tall as the text beside it; the code itself stays in the text for screen readers
 * and copying. Any other code is shown as its letter.
 */
import classnames from "classnames";
import type { ComponentType, SVGProps } from "react";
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
}

/**
 * @param props - {@link SexMarkProps}.
 * @returns The glyph with the code as hidden text, or the bare code when it has no glyph.
 */
export const SexMark = ({ sex, className }: SexMarkProps) => {
  const Glyph = GLYPHS[sex.toUpperCase()];
  return Glyph ? (
    <span className={classnames(styles.sexmark, className)} title={sex}>
      <Glyph className={styles.glyph} aria-hidden={"true"} />
      <span className={styles.code}>{sex}</span>
    </span>
  ) : (
    <span className={className}>{sex}</span>
  );
};

export default SexMark;
