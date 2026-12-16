/**
 * A calm empty state: a glyph, a title and one line of body, centred in its box.
 *
 * Impersonal: the glyph and the words come from the caller; an optional `children` slot holds
 * actions under the text.
 */
import type { ComponentType, ReactNode, SVGProps } from "react";
import styles from "@/components/emptyState/index.module.scss";

/** Props of {@link EmptyState}. */
export interface EmptyStateProps {
  /** Glyph component (react-icons). */
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
  title: string;
  body?: string;
  children?: ReactNode;
  className?: string;
}

/**
 * @param props - {@link EmptyStateProps}.
 * @returns The empty state.
 */
export const EmptyState = ({
  icon: Icon,
  title,
  body,
  children,
  className,
}: EmptyStateProps) => (
  <div
    className={
      className ? `${styles.emptyState} ${className}` : styles.emptyState
    }
  >
    {Icon ? <Icon className={styles.icon} aria-hidden={"true"} /> : null}
    <p className={`${styles.title} wrap`}>{title}</p>
    {body ? <p className={`${styles.body} wrap`}>{body}</p> : null}
    {children ? <div className={styles.actions}>{children}</div> : null}
  </div>
);

export default EmptyState;
