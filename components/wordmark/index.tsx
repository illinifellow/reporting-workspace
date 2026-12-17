/**
 * The wordmark: the product name set large, its letters filled with the brand gradient
 * (`--wordmarkGradient`). One look for every surface that names the product (welcome, preloader,
 * sign-in); a call site sizes it through `--wordmarkSize` and places it through `className`.
 */
import type { ReactNode } from "react";
import styles from "@/components/wordmark/index.module.scss";

/**
 * @param props.tag - The element drawn: `p` by default, `h1` where the name heads the page.
 * @param props.className - Placement and size from the call site.
 * @param props.ariaHidden - Hides the name from assistive technology where it repeats a label.
 * @param props.children - The name.
 * @returns The wordmark.
 */
export const Wordmark = ({
  tag: Tag = "p",
  className,
  ariaHidden,
  children,
}: {
  tag?: "p" | "h1";
  className?: string;
  ariaHidden?: boolean;
  children: ReactNode;
}) => (
  <Tag
    className={className ? `${styles.wordmark} ${className}` : styles.wordmark}
    aria-hidden={ariaHidden || undefined}
  >
    {children}
  </Tag>
);

export default Wordmark;
