"use client";
/**
 * @file Userpic: the round mark of one person, either their letters on a tinted disc or a
 * generated likeness. The consumer picks the form, the tint and the component that draws the
 * likeness; the userpic knows nothing about accounts.
 */
import classnames from "classnames";
import type { ComponentType } from "react";
import type { LikenessProps } from "@/components/userpic/likeness";
import styles from "@/components/userpic/index.module.scss";

/** Disc tints past the default accent; a stylesheet class each, picked by number. */
const TINTS = [
  styles._tint1,
  styles._tint2,
  styles._tint3,
  styles._tint4,
  styles._tint5,
  styles._tint6,
];

/** Props of {@link Userpic}. */
export interface UserpicProps {
  /** Letters on the disc while no likeness is shown, usually one or two. */
  letters: string;
  /** Input the likeness is generated from. */
  seed: string;
  /**
   * Disc tint: `0` (default) keeps the accent fill; any other number picks one of the six tints,
   * cycling, so consecutive numbers always differ. Ignored while the likeness is shown.
   */
  tint?: number;
  /** Shows the likeness instead of the letters. Default `false`. */
  showLikeness?: boolean;
  /** Draws the likeness from `seed`; rendered only while `showLikeness` is set (may be lazy). */
  likeness: ComponentType<LikenessProps>;
  /** Extra class; the size comes from `--userpicSize` on it or an ancestor. */
  className?: string;
}

/**
 * @param props - {@link UserpicProps}.
 * @returns A decorative (`aria-hidden`) disc with the letters or the likeness.
 */
export const Userpic = ({
  letters,
  seed,
  tint = 0,
  showLikeness = false,
  likeness: Likeness,
  className,
}: UserpicProps) => (
  <span
    className={classnames(
      styles.userpic,
      tint ? TINTS[(tint - 1) % TINTS.length] : null,
      className,
    )}
    aria-hidden={true}
  >
    {showLikeness ? (
      <Likeness seed={seed} className={styles.likeness} />
    ) : (
      letters
    )}
  </span>
);

export default Userpic;
