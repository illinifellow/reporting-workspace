/**
 * Button: the one clickable control of the workstation, in a few visual variants.
 *
 * Impersonal: no strings, no store. The variant sets the look through `data-variant`; `size`
 * picks the compact height; `Icon` draws a leading glyph (alone it makes an icon button); `state`
 * shows a spinner (`loading`) or the settled look (`done`); `active` marks a toggled icon button.
 * A disabled button stays in place, dimmed, and its `title` says why (the caller's words).
 */
import classnames from "classnames";
import { forwardRef } from "react";
import type {
  ButtonHTMLAttributes,
  ComponentType,
  ReactNode,
  SVGProps,
} from "react";
import styles from "@/components/button/index.module.scss";

/** The compact size key. */
export const COMPACT = "small";

/** Props of {@link Button}. */
export interface ButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "type"
> {
  /** Leading glyph component (react-icons). */
  Icon?: ComponentType<SVGProps<SVGSVGElement>>;
  /** `primary` (accent fill), `secondary` (card fill), `ghost`, `icon`, `dashed`, `danger`; absent = bare. */
  variant?: string;
  /** `small` for the compact height; absent = the control height. */
  size?: string;
  /** `loading` shows a spinner and blocks presses; `done` is the settled look. */
  state?: "loading" | "done" | null;
  /** Toggled-on look of an icon button. */
  active?: boolean;
  /** HTML type; defaults to `button` so a button never submits a form by accident. */
  type?: "button" | "submit" | "reset";
  children?: ReactNode;
}

/**
 * @param props - {@link ButtonProps}.
 * @param ref - The `<button>` element, for a caller that anchors something to it (a menu, a popover).
 * @returns The button.
 */
const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      Icon,
      variant,
      size,
      state = null,
      active = false,
      type = "button",
      className,
      disabled,
      children,
      ...rest
    },
    ref,
  ) => (
    <button
      ref={ref}
      {...rest}
      type={type}
      className={classnames(styles.button, className, {
        [styles._small]: size === COMPACT,
        [styles._iconOnly]: !!Icon && !children,
      })}
      data-variant={variant}
      data-state={state ?? undefined}
      data-active={active || undefined}
      disabled={disabled || state === "loading"}
      aria-busy={state === "loading" || undefined}
    >
      {state === "loading" ? (
        <span className={styles.spinner} aria-hidden={"true"} />
      ) : Icon ? (
        <Icon className={styles.icon} aria-hidden={"true"} />
      ) : null}
      {children}
    </button>
  ),
);
Button.displayName = "Button";

export default Button;
