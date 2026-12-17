/**
 * @file Brandmark: the product's mark, drawn from `public/logo.svg` as a mask over a fill, so the
 * caller tints it with any colour or gradient through `--brandmarkFill` and sizes it through
 * `--brandmarkSize`.
 *
 * Impersonal: decorative only, hidden from assistive technology; the caller names the product in
 * text beside it.
 */
import classNames from "classnames";
import styles from "@/components/brandmark/index.module.scss";

/** Props of {@link Brandmark}. */
export interface BrandmarkProps {
  /** Extra class for placement, size and fill tokens. */
  className?: string;
}

/**
 * Draws the mark.
 *
 * @param props - See {@link BrandmarkProps}.
 * @returns A decorative square span.
 */
export const Brandmark = ({ className }: BrandmarkProps) => (
  <span
    className={classNames(styles.brandmark, className)}
    aria-hidden={"true"}
  />
);
