/**
 * A toolbar button with its glyph and its words, for OHIF's toolbar (`uiType` registered by the
 * extension, `index.ts`): the viewer's one text action, "Add key image", in the workstation's accent.
 *
 * Takes what OHIF's toolbar hands every button: `icon` (a name in OHIF's icon set), `label`, `tooltip`,
 * `disabled` and `onInteraction`, which runs the button's `commands`. Impersonal: no strings, no store.
 */
import { Icons } from "@ohif/ui-next";
import styles from "@/modules/ohifext/components/labelbutton/index.module.scss";

/** Props OHIF's toolbar passes. */
export interface LabelButtonProps {
  id: string;
  /** Name of the glyph in OHIF's icon set. */
  icon: string;
  label: string;
  /** Hint on hover; the label when absent. */
  tooltip?: string;
  disabled?: boolean;
  commands?: unknown;
  onInteraction?: (details: { itemId: string; commands?: unknown }) => void;
}

/**
 * @param props - {@link LabelButtonProps}.
 * @returns The button.
 */
export const LabelButton = ({
  id,
  icon,
  label,
  tooltip,
  disabled,
  commands,
  onInteraction,
}: LabelButtonProps) => (
  <button
    type={"button"}
    className={styles.labelButton}
    data-cy={id}
    data-label-button={""}
    data-hint={tooltip ?? label}
    disabled={disabled}
    onClick={() => onInteraction?.({ itemId: id, commands })}
  >
    <Icons.ByName name={icon} className={styles.icon} aria-hidden={"true"} />
    {label}
  </button>
);
