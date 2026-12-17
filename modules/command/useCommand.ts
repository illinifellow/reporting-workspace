/**
 * Everything a control needs to show one command: its title, icon, availability with the
 * reason, its shortcut, and an `invoke` that sends it down the one path (`command/INVOKE`).
 */
import { useCallback } from "react";
import { shallowEqual } from "react-redux";
import { findCommand } from "@/modules/command/catalog";
import { commandActions } from "@/modules/command/reducer";
import {
  selectCommandBlock,
  selectCommandIcon,
  selectCommandPending,
} from "@/modules/command/selectors";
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
  /** Whether the command's action is running: its controls show a spinner and stay inert. */
  pending: boolean;
  /** Whether the command reports its running action at all (declares `pending`). */
  tracksPending: boolean;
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
 * Builds a command's view from what the store and the strings say about it. One rule for every
 * control that shows a command, single or in a list.
 *
 * @param id - Command id.
 * @param strings - The command strings.
 * @param reasonKey - Why it is blocked (`selectCommandBlock`), `null` when it can run.
 * @param binding - Its key binding, when it has one.
 * @param invoke - Sends it down the command path.
 * @returns The view.
 */
const describeCommand = (
  id: string,
  strings: ReturnType<typeof resolveCommandStrings>,
  reasonKey: string | null,
  binding: ReturnType<ReturnType<typeof selectBinding>>,
  invoke: CommandView["invoke"],
  icon: CommandIcon | undefined,
  pending = false,
): CommandView => {
  const title = strings.titles[id];
  const blocked = reasonKey
    ? reasonKey === "unknown"
      ? strings.unknown.replace("{id}", id)
      : strings.reasons[reasonKey]
    : null;
  const keys = binding?.chord ? chordKeys(binding.chord) : null;
  const leader = leaderKeysOf(id, binding?.leader ?? null);
  const shortcut = keys?.join("") ?? leader?.join(" ");
  const gesture = SHORTCUTS_CONFIG.gestures.find(
    (entry) => entry.command === id,
  );
  const ready = shortcut ? `${title} (${shortcut})` : title;
  return {
    title,
    icon,
    blocked,
    pending,
    tracksPending: findCommand(id)?.pending !== undefined,
    chordKeys: keys,
    leaderKeys: leader,
    hint: blocked
      ? `${title} — ${blocked}`
      : gesture
        ? `${ready} · ${strings.gesture.replace("{modifier}", gesture.modifier)}`
        : ready,
    invoke,
  };
};

/**
 * @param id - Command id.
 * @param args - Arguments it is invoked with.
 * @returns The command's view.
 */
export const useCommand = (id: string, args?: unknown): CommandView => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveCommandStrings);
  const reasonKey = useAppSelector((state) =>
    selectCommandBlock(state, id, args),
  );
  const binding = useAppSelector(selectBinding(id));
  const icon = useAppSelector((state) => selectCommandIcon(state, id, args));
  const pending = useAppSelector((state) => selectCommandPending(state, id));
  const invoke = useCallback(
    (source: CommandSource = "pointer") =>
      dispatch(commandActions.INVOKE({ id, args, source })),
    [dispatch, id, args],
  );
  return describeCommand(
    id,
    strings,
    reasonKey,
    binding,
    invoke,
    icon,
    pending,
  );
};

/**
 * The views of several commands at once (a toolbar folding its buttons into a menu needs them as
 * data). Invoked without arguments.
 *
 * @param ids - Command ids, in order.
 * @returns One view per id, in the same order.
 */
export const useCommandViews = (ids: readonly string[]): CommandView[] => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveCommandStrings);
  const reasonKeys = useAppSelector(
    (state) => ids.map((id) => selectCommandBlock(state, id)),
    shallowEqual,
  );
  const bindings = useAppSelector(
    (state) => ids.map((id) => selectBinding(id)(state)),
    shallowEqual,
  );
  const icons = useAppSelector(
    (state) => ids.map((id) => selectCommandIcon(state, id)),
    shallowEqual,
  );
  const pendings = useAppSelector(
    (state) => ids.map((id) => selectCommandPending(state, id)),
    shallowEqual,
  );
  return ids.map((id, index) =>
    describeCommand(
      id,
      strings,
      reasonKeys[index],
      bindings[index],
      (source = "pointer") => dispatch(commandActions.INVOKE({ id, source })),
      icons[index],
      pendings[index],
    ),
  );
};

/**
 * Sends any command down the one path (`command/INVOKE`, source `pointer`): for controls built
 * from data (a list of tabs, sections, columns) whose press is one command with its arguments.
 *
 * @returns `invoke(id, args)`.
 */
export const useInvoke = () => {
  const dispatch = useAppDispatch();
  return useCallback(
    (id: string, args?: unknown) =>
      dispatch(commandActions.INVOKE({ id, args, source: "pointer" })),
    [dispatch],
  );
};

/**
 * The attributes that name the command a control runs, read by the screen map
 * (`modules/uimap/snapshot`) so voice says the command rather than a click.
 *
 * @param id - Command id.
 * @param args - Its arguments, when it takes some.
 * @returns `data-command` and, with arguments, `data-command-args` (JSON).
 */
export const commandMark = (id: string, args?: unknown) => ({
  "data-command": id,
  ...(args === undefined ? {} : { "data-command-args": JSON.stringify(args) }),
});
