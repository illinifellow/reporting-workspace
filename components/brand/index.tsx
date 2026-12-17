/**
 * @file brand — the product's lockup: its mark over its name, both in the brand gradient, at one
 * size everywhere it appears (sign-in, welcome, error pages, preloader), so the product is drawn
 * the same way on every door into it.
 *
 * Key dependencies: the shared mark (`components/brandmark`) and wordmark (`components/wordmark`).
 */
import classNames from "classnames";
import { Brandmark } from "@/components/brandmark";
import { Wordmark } from "@/components/wordmark";
import styles from "@/components/brand/index.module.scss";

/**
 * The mark over the name.
 *
 * @param props.name - The product's name, written under the mark.
 * @param props.tag - Element of the name: `h1` where it heads the page, `p` (default) elsewhere.
 * @param props.ariaHidden - Hides the lockup from assistive technology where the page says the
 *   name another way.
 * @param props.className - Placement from the consumer (margins, animation).
 * @param props.nameClassName - Extra class on the name (an animation of the name alone).
 * @returns The lockup.
 */
export const Brand = ({
  name,
  tag = "p",
  ariaHidden,
  className,
  nameClassName,
}: {
  name: string;
  tag?: "p" | "h1";
  ariaHidden?: boolean;
  className?: string;
  nameClassName?: string;
}) => (
  <div
    className={classNames(styles.brand, className)}
    aria-hidden={ariaHidden || undefined}
  >
    <Brandmark className={styles.mark} />
    <Wordmark tag={tag} className={classNames(styles.name, nameClassName)}>
      {name}
    </Wordmark>
  </div>
);

export default Brand;
