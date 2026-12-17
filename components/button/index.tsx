/**
 * Button: the one clickable control of the workstation, in a few visual variants.
 *
 * Impersonal: no strings, no store. The variant sets the look through `data-variant`; `size`
 * picks the compact height; `Icon` draws a leading glyph (alone it makes an icon button); `state`
 * shows the shared Spinner (`loading`) or the settled look (`done`); `active` marks a toggled icon
 * button. While loading the button keeps its size: the spinner takes the glyph's place, or, with no
 * glyph, sits centred over the label, which keeps its room unseen; the button is disabled and
 * `aria-busy`. Callers bind `state` to their slice's request status, never to local state.
 * A disabled button stays in place, dimmed, and its hint (`data-hint`) says why (the caller's words).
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
import { usePresence } from "@/components/presence";
import { Spinner } from "@/components/spinner";

/** The compact size key. */
export const COMPACT = "small";

/** The smallest size key: a button at a chip's height, for actions inside a card or a row of text. */
export const MINI = "mini";

/** Props of {@link Button}. */
export interface ButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "type" | "title"
> {
  /** Leading glyph component (react-icons). */
  Icon?: ComponentType<SVGProps<SVGSVGElement>>;
  /** `primary` (accent fill), `secondary` (card fill), `positive` (the positive green on its wash), `ghost`, `icon`, `dashed`, `danger`; absent = bare. */
  variant?: string;
  /** `small` ({@link COMPACT}) for the compact height, `mini` ({@link MINI}) for a chip's height; absent = the control height. */
  size?: string;
  /** `loading` shows a spinner in place and blocks presses; `done` is the settled look. */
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
  ) => {
    const loading = state === "loading";
    // The spinner stays while it fades out, and so does the box that places it over the label.
    const spin = usePresence<HTMLSpanElement>(loading);
    const spinnerBox = spin.mounted ? (
      <span ref={spin.ref} className={styles.spinnerBox} {...spin.exitProps}>
        <Spinner className={styles.spinner} />
      </span>
    ) : null;
    return (
      <button
        ref={ref}
        {...rest}
        type={type}
        className={classnames(styles.button, className, {
          [styles._small]: size === COMPACT,
          [styles._mini]: size === MINI,
          [styles._iconOnly]: !!Icon && !children,
          [styles._overlaid]: spin.mounted && !Icon,
        })}
        data-variant={variant}
        data-state={state ?? undefined}
        data-active={active || undefined}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
      >
        {/* A glyph and the spinner share one box and cross-fade; without a glyph the spinner
            fades in and out over the label. */}
        {Icon ? (
          <span className={styles.glyph}>
            <Icon
              className={styles.icon}
              aria-hidden={"true"}
              data-held={loading || undefined}
            />
            {spinnerBox}
          </span>
        ) : (
          spinnerBox
        )}
        {loading && !Icon ? (
          <span className={styles.held}>{children}</span>
        ) : (
          children
        )}
      </button>
    );
  },
);
Button.displayName = "Button";

export default Button;
