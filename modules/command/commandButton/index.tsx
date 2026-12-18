/**
 * A button built from a command: its label, icon, availability with the reason and its shortcut
 * all come from the command catalogue and the keymap, and a press goes down the one path
 * (`command/INVOKE`, source `pointer`). So a button never disagrees with its chord or its phrase.
 */
import Button from "@/components/button";
import { useHoverHint } from "@/components/hoverHint";
import { resolveCommandStrings } from "@/modules/command/strings";
import { useCommand } from "@/modules/command/useCommand";
import { useStrings } from "@/modules/i18n";

/** Props of {@link CommandButton}. */
export interface CommandButtonProps {
  /** Command id. */
  id: string;
  /** Arguments the command is invoked with. */
  args?: unknown;
  /** Button variant (see `components/button`); `icon` shows the glyph alone. */
  variant?: string;
  /** `small` for the compact size. */
  size?: string;
  /** Visible label instead of the command title (icon variant shows none). */
  label?: string;
  /** Toggled-on look. */
  active?: boolean;
  className?: string;
  /**
   * A reason key (`strings.reasons`) the caller knows the command cannot run for; it disables the
   * button and its hint says why when the command itself is not blocked already. Absent: none.
   */
  blockedBy?: string;
}

/**
 * @param props - {@link CommandButtonProps}.
 * @returns The button, disabled when the command cannot run; its name, chord or the reason it
 *   cannot run shows in the app's hover hint, never as the browser's native tooltip.
 */
export const CommandButton = ({
  id,
  args,
  variant = "icon",
  size,
  label,
  active,
  className,
  blockedBy,
}: CommandButtonProps) => {
  const view = useCommand(id, args);
  const strings = useStrings(resolveCommandStrings);
  const callerBlock =
    view.blocked === null && blockedBy ? strings.reasons[blockedBy] : null;
  const hintHandlers = useHoverHint(
    callerBlock ? `${view.title} — ${callerBlock}` : view.hint,
  );
  return (
    <Button
      {...hintHandlers}
      variant={variant}
      size={size}
      Icon={view.icon}
      active={active}
      className={className}
      state={view.pending ? "loading" : null}
      disabled={view.blocked !== null || callerBlock !== null}
      aria-label={view.title}
      data-command={id}
      onClick={() => view.invoke("pointer")}
    >
      {variant === "icon" ? null : (label ?? view.title)}
    </Button>
  );
};

export default CommandButton;
