/**
 * The keymap: the configured bindings with the reader's overrides on top, and the checks the
 * settings screen shows (conflicts, reserved chords).
 *
 * One data set, read by the keyboard layer, the palette, button titles and the three views of
 * Settings → Shortcuts. An override replaces one half of a binding (`chord` or `leader`); `null`
 * unbinds it on purpose.
 */
import { isMacHost } from "@/modules/platform";
import { SHORTCUTS_CONFIG } from "@/modules/shortcuts/config";
import type { CommandArea, CommandDescriptor } from "@/modules/command/types";
import { isPaneId, paneFamily } from "@/modules/workstation/panes";

/** The reader's change of one command's binding. */
export interface BindingOverride {
  chord?: string | null;
  leader?: string | null;
}

/** Overrides by command id. */
export type ShortcutOverrides = Record<string, BindingOverride>;

/** The effective binding of one command. */
export interface Binding {
  command: string;
  chord: string | null;
  leader: string | null;
  /** Whether either half differs from the default. */
  modified: boolean;
}

const DEFAULTS = new Map(
  SHORTCUTS_CONFIG.bindings.map((binding) => [binding.command, binding]),
);

/**
 * The letter of a command area on the leader map.
 *
 * @param area - Command area.
 * @returns The letter, or `null` for an area with no leader row.
 */
export const areaLetter = (area: CommandArea): string | null =>
  SHORTCUTS_CONFIG.areas.find((entry) => entry.area === area)?.letter ?? null;

/**
 * Builds the effective binding of every command.
 *
 * @param commands - The command catalogue.
 * @param overrides - The reader's overrides.
 * @returns One binding per command, in catalogue order.
 */
export const buildKeymap = (
  commands: readonly CommandDescriptor[],
  overrides: ShortcutOverrides,
): Binding[] =>
  commands.map((command) => {
    const fallback = DEFAULTS.get(command.id);
    const override = overrides[command.id] ?? {};
    const chord =
      override.chord !== undefined ? override.chord : (fallback?.chord ?? null);
    const leader =
      areaLetter(command.area) === null
        ? null
        : override.leader !== undefined
          ? override.leader
          : (fallback?.leader ?? null);
    return {
      command: command.id,
      chord,
      leader,
      modified:
        (override.chord !== undefined &&
          override.chord !== (fallback?.chord ?? null)) ||
        (override.leader !== undefined &&
          override.leader !== (fallback?.leader ?? null)),
    };
  });

/**
 * Whether a chord is one the workstation never takes: the leader key alone, the browser's own
 * chords and, outside macOS, the `reservedPrefixesOutsideMac` ones.
 *
 * @param chord - Chord string.
 * @param mac - Whether ⌘ is the main modifier.
 * @returns True for a reserved chord.
 */
export const isReservedChord = (
  chord: string,
  mac: boolean = isMacHost(),
): boolean =>
  chord === SHORTCUTS_CONFIG.leader.code ||
  SHORTCUTS_CONFIG.reserved.includes(chord) ||
  (!mac &&
    SHORTCUTS_CONFIG.reservedPrefixesOutsideMac.some((prefix) =>
      chord.startsWith(prefix),
    ));

/**
 * Commands whose bindings clash with another's: the same chord where both can fire (either has
 * no pane, or both the same pane), or the same leader letter in the same area.
 *
 * @param keymap - Effective bindings.
 * @param commands - The command catalogue.
 * @returns Conflicting command ids by command id.
 */
export const findConflicts = (
  keymap: readonly Binding[],
  commands: readonly CommandDescriptor[],
): Map<string, string[]> => {
  const byId = new Map(commands.map((command) => [command.id, command]));
  const conflicts = new Map<string, string[]>();
  const add = (one: string, other: string) =>
    conflicts.set(one, [...(conflicts.get(one) ?? []), other]);
  keymap.forEach((binding, index) => {
    const command = byId.get(binding.command);
    keymap.slice(index + 1).forEach((other) => {
      const otherCommand = byId.get(other.command);
      if (!command || !otherCommand) return;
      const chordClash =
        binding.chord !== null &&
        binding.chord === other.chord &&
        (!command.pane ||
          !otherCommand.pane ||
          command.pane === otherCommand.pane);
      const leaderClash =
        binding.leader !== null &&
        binding.leader === other.leader &&
        command.area === otherCommand.area;
      if (chordClash || leaderClash) {
        add(binding.command, other.command);
        add(other.command, binding.command);
      }
    });
  });
  return conflicts;
};

/**
 * Finds the command a leader sequence names.
 *
 * @param keymap - Effective bindings.
 * @param commands - The command catalogue.
 * @param areaKey - The area letter pressed after the leader.
 * @param actionKey - The action letter.
 * @returns The command id, or `null`.
 */
export const resolveLeader = (
  keymap: readonly Binding[],
  commands: readonly CommandDescriptor[],
  areaKey: string,
  actionKey: string,
): string | null => {
  const area = SHORTCUTS_CONFIG.areas.find(
    (entry) => entry.letter === areaKey,
  )?.area;
  if (!area) return null;
  const areaIds = new Set(
    commands
      .filter((command) => command.area === area)
      .map((command) => command.id),
  );
  return (
    keymap.find(
      (binding) => areaIds.has(binding.command) && binding.leader === actionKey,
    )?.command ?? null
  );
};

/**
 * Finds the command a chord fires with the given pane focused.
 *
 * @param keymap - Effective bindings.
 * @param commands - The command catalogue.
 * @param chord - The pressed chord.
 * @param focusedPane - The focused pane; a pane of the viewer family (a prior viewer) fires the
 *   viewer's chords.
 * @returns The command id, or `null`. A pane command wins over a global one on the same chord.
 */
export const resolveChord = (
  keymap: readonly Binding[],
  commands: readonly CommandDescriptor[],
  chord: string,
  focusedPane: string,
): string | null => {
  const byId = new Map(commands.map((command) => [command.id, command]));
  const family = isPaneId(focusedPane) ? paneFamily(focusedPane) : focusedPane;
  const candidates = keymap
    .filter((binding) => binding.chord === chord)
    .map((binding) => byId.get(binding.command))
    .filter(
      (command): command is CommandDescriptor =>
        !!command && (!command.pane || command.pane === family),
    );
  return (
    (candidates.find((command) => command.pane) ?? candidates[0])?.id ?? null
  );
};
