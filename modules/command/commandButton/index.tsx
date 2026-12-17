/**
 * A button built from a command: its label, icon, availability with the reason and its shortcut
 * all come from the command catalogue and the keymap, and a press goes down the one path
 * (`command/INVOKE`, source `pointer`). So a button never disagrees with its chord or its phrase.
 */
import Button from "@/components/button";
import { useDwellHint } from "@/components/dwellhint";
import { useCommand } from "@/modules/command/useCommand";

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
}

/**
 * @param props - {@link CommandButtonProps}.
 * @returns The button, disabled with its reason as the title when the command cannot run.
 */
export const CommandButton = ({
  id,
  args,
  variant = "icon",
  size,
  label,
  active,
  className,
}: CommandButtonProps) => {
  const view = useCommand(id, args);
  const hintHandlers = useDwellHint(view.hint);
  return (
    <Button
      {...hintHandlers}
      variant={variant}
      size={size}
      Icon={view.icon}
      active={active}
      className={className}
      state={view.pending ? "loading" : null}
      disabled={view.blocked !== null}
      aria-label={view.title}
      title={view.hint}
      data-command={id}
      onClick={() => view.invoke("pointer")}
    >
      {variant === "icon" ? null : (label ?? view.title)}
    </Button>
  );
};

export default CommandButton;
