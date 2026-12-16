/**
 * Everything a control needs to show one command: its title, icon, availability with the
 * reason, its shortcut, and an `invoke` that sends it down the one path (`command/INVOKE`).
 */
import { useCallback } from "react";
import { findCommand } from "@/modules/command/catalog";
import { commandActions } from "@/modules/command/reducer";
import { selectCommandBlock } from "@/modules/command/selectors";
import { resolveCommandStrings } from "@/modules/command/strings";
import type { CommandIcon, CommandSource } from "@/modules/command/types";
import { useStrings } from "@/modules/i18n";
import { chordKeys } from "@/modules/shortcuts/chord";
import { SHORTCUTS_CONFIG } from "@/modules/shortcuts/config";
import { areaLetter } from "@/modules/shortcuts/keymap";
import { selectBinding } from "@/modules/shortcuts/selectors";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** What {@link useCommand} returns. */
export interface CommandView {
  title: string;
  icon?: CommandIcon;
  /** Reason text when unavailable, else `null`. */
  blocked: string | null;
  /** Key caps of the chord, or `null`. */
  chordKeys: string[] | null;
  /** Key caps of the leader sequence, or `null`. */
  leaderKeys: string[] | null;
  /** The title with the shortcut (or the reason), for a tooltip. */
  hint: string;
  invoke: (source?: CommandSource) => void;
}

/**
 * Builds the leader sequence's key caps of a command.
 *
 * @param id - Command id.
 * @param letter - The bound action letter, or `null`.
 * @returns `[Space, W, O]`, or `null` when unbound or the area has no leader row.
 */
export const leaderKeysOf = (
  id: string,
  letter: string | null,
): string[] | null => {
  const command = findCommand(id);
  const area = command ? areaLetter(command.area) : null;
  return letter && area ? [SHORTCUTS_CONFIG.leader.label, area, letter] : null;
};

/**
 * @param id - Command id.
 * @param args - Arguments it is invoked with.
 * @returns The command's view.
 */
export const useCommand = (id: string, args?: unknown): CommandView => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveCommandStrings);
  const command = findCommand(id);
  const reasonKey = useAppSelector((state) =>
    selectCommandBlock(state, id, args),
  );
  const binding = useAppSelector(selectBinding(id));
  const title = strings.titles[id];
  const blocked = reasonKey
    ? reasonKey === "unknown"
      ? strings.unknown.replace("{id}", id)
      : strings.reasons[reasonKey]
    : null;
  const keys = binding?.chord ? chordKeys(binding.chord) : null;
  const leader = leaderKeysOf(id, binding?.leader ?? null);
  const shortcut = keys?.join("") ?? leader?.join(" ");
  const invoke = useCallback(
    (source: CommandSource = "pointer") =>
      dispatch(commandActions.INVOKE({ id, args, source })),
    [dispatch, id, args],
  );
  return {
    title,
    icon: command?.icon,
    blocked,
    chordKeys: keys,
    leaderKeys: leader,
    hint: blocked
      ? `${title} — ${blocked}`
      : shortcut
        ? `${title} (${shortcut})`
        : title,
    invoke,
  };
};
