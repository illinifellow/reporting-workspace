/**
 * An action drawn over a viewport's image: a glyph and short words, barely visible at rest so the
 * image stays clear. Its brightness at rest comes from the call site's `--viewportActionOpacity`
 * (raised while the pointer is over the viewport); over the action itself it shows at full strength.
 *
 * A press never reaches the viewport under it: pointer and mouse presses and double clicks stop at
 * the action, so no image tool starts and the viewport does not maximize. Unavailable, it stays in
 * place, dimmed and inert, and its hint says why. Impersonal: its words, hint and glyph arrive as
 * props.
 */
import type { SyntheticEvent } from "react";
import type { IconType } from "react-icons";
import styles from "@/modules/ohifext/components/viewportaction/index.module.scss";

/** Props of {@link ViewportAction}. */
export interface ViewportActionProps {
  /** Glyph before the words. */
  icon: IconType;
  /** Short words of the action. */
  label: string;
  /** Hover hint (`data-hint`): what a press does, or why it is unavailable. */
  hint: string;
  /** Unavailable: dimmed, inert, the hint says why. */
  disabled: boolean;
  /** Called on a press while available. */
  onPress: () => void;
}

/** Keeps a press on the action from reaching the viewport's tools. */
const stop = (event: SyntheticEvent) => event.stopPropagation();

/**
 * @param props - {@link ViewportActionProps}.
 * @returns The action.
 */
export const ViewportAction = ({
  icon: Icon,
  label,
  hint,
  disabled,
  onPress,
}: ViewportActionProps) => (
  <button
    type={"button"}
    className={styles.viewportAction}
    data-hint={hint}
    aria-disabled={disabled}
    onPointerDown={stop}
    onMouseDown={stop}
    onTouchStart={stop}
    onDoubleClick={stop}
    onClick={(event) => {
      event.stopPropagation();
      if (!disabled) onPress();
    }}
  >
    <Icon className={styles.icon} aria-hidden={"true"} />
    {label}
  </button>
);
