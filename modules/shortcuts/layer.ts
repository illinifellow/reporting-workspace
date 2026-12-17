/**
 * The keyboard layer: key events in, `command/INVOKE` out.
 *
 * Tier 1: a chord bound to a command invokes it (a pane's command only while that pane has the
 * focus). Inside a text field only chords with a modifier count; single keys belong to the text.
 * A dismiss chord (`dismissChords`, Escape) whose command cannot run now is left to the page untold.
 * Keys pressed inside a modal dialog or a shortcut recorder are theirs and never reach a command;
 * a dismiss chord pressed while a floating surface (dialog, popover, menu) is open closes it alone.
 * Tier 2: a tap of the leader key (shorter than `holdMs`) arms the leader; the next letter picks
 * an area, the one after it the command. While armed, the status bar shows a short mono hint
 * ("Space · W V R D P S", then "Space W · F M C …"); Escape, an unknown letter or the
 * command itself clears it. Holding the leader key longer is push-to-talk.
 * Push-to-talk also has a chord of its own, bound to `voice.listen` like any other (default
 * `Alt+Space`): its key down starts listening, its key up (or a modifier's) stops it; inside a
 * text field it counts only when the chord has ⌘, Ctrl or Alt.
 *
 * Written as a plain object over `getState`/`dispatch`, because a key event must be prevented
 * (or not) synchronously, while the event is still being dispatched.
 */
import { isMacHost } from "@/modules/platform";
import type { UnknownAction } from "@reduxjs/toolkit";
import { COMMANDS } from "@/modules/command/catalog";
import { commandActions } from "@/modules/command/reducer";
import { selectCommandBlock } from "@/modules/command/selectors";
import {
  chordFromEvent,
  isTextTarget,
  MODIFIER_CODES,
} from "@/modules/shortcuts/chord";
import { SHORTCUTS_CONFIG } from "@/modules/shortcuts/config";
import {
  areaLetter,
  resolveChord,
  resolveLeader,
} from "@/modules/shortcuts/keymap";
import { selectKeymap } from "@/modules/shortcuts/selectors";
import { statusActions } from "@/modules/status/reducer";
import { selectFocusedPane } from "@/modules/workstation/selectors";
import type { RootState } from "@/store/state";

/** The parts of a key event the layer reads. */
export interface LayerKeyEvent {
  code: string;
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  target: EventTarget | null;
  timeStamp: number;
  preventDefault: () => void;
}

/** What the layer needs from the store. */
export interface LayerStore {
  getState: () => RootState;
  dispatch: (action: UnknownAction) => unknown;
}

/** The leader's progress. */
type LeaderPhase =
  | { kind: "idle" }
  | { kind: "pressed"; at: number }
  | { kind: "listening" }
  | { kind: "area" }
  | { kind: "action"; area: string };

/** The command a held leader key or the push-to-talk chord runs, `{ on }` on press and release. */
const LISTEN_COMMAND = "voice.listen";

/** The area letters, in leader-map order. */
const AREA_LETTERS = SHORTCUTS_CONFIG.areas.map((entry) => entry.letter);

/**
 * The letter a key event types on the leader, layout-independent.
 *
 * @param code - `KeyboardEvent.code`.
 * @returns `W` for `KeyW`, else `null`.
 */
const letterOf = (code: string): string | null =>
  /^Key[A-Z]$/.test(code) ? code.slice(3) : null;

/**
 * Whether a key event is aimed at a shortcut recorder, which takes every key for itself.
 *
 * @param target - The event target.
 * @returns True inside an element marked `data-shortcut-recorder`.
 */
export const isRecorderTarget = (target: EventTarget | null): boolean =>
  typeof (target as Element | null)?.closest === "function" &&
  (target as Element).closest("[data-shortcut-recorder]") !== null;

/**
 * Whether a key event is aimed inside a modal dialog, a question answered before the workspace
 * goes on: its keys (Escape, Enter, Tab) are the dialog's alone.
 *
 * @param target - The event target.
 * @returns True inside an element marked `aria-modal="true"`.
 */
export const isModalTarget = (target: EventTarget | null): boolean =>
  typeof (target as Element | null)?.closest === "function" &&
  (target as Element).closest('[aria-modal="true"]') !== null;

/** Floating surfaces that close on a dismiss chord of their own. */
const FLOATING_SURFACES =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

/**
 * Whether a floating surface (a dialog, a popover, a menu, a list of options) is open in the
 * window a key event happens in: a dismiss chord then closes that surface alone, never the
 * workspace behind it, wherever the focus is (a popover may leave it on its trigger).
 *
 * @param target - The event target.
 * @returns True when the target's document holds an element whose role is `dialog`,
 *   `alertdialog`, `menu` or `listbox`; false for a target outside any document.
 */
export const isFloatingOpen = (target: EventTarget | null): boolean => {
  const root = (target as Node | null)?.getRootNode?.();
  return (
    typeof (root as ParentNode | undefined)?.querySelector === "function" &&
    (root as ParentNode).querySelector(FLOATING_SURFACES) !== null
  );
};

/**
 * Creates the keyboard layer over a store.
 *
 * @param store - `getState` and `dispatch`.
 * @param mac - Whether ⌘ is the main modifier (read from the platform by default).
 * @returns Key-down and key-up handlers.
 */
export const createKeyboardLayer = (
  store: LayerStore,
  mac: boolean = isMacHost(),
) => {
  let phase: LeaderPhase = { kind: "idle" };
  /** The key code of the push-to-talk chord held now, or `null`. */
  let talking: string | null = null;
  const hint = (text: string | null) =>
    store.dispatch(statusActions.SET_LEADER_HINT(text));
  const invoke = (id: string, args?: unknown) =>
    store.dispatch(commandActions.INVOKE({ id, args, source: "keyboard" }));
  const reset = () => {
    if (phase.kind === "area" || phase.kind === "action") hint(null);
    phase = { kind: "idle" };
  };
  const leaderLabel = SHORTCUTS_CONFIG.leader.label;

  /** Letters bound in an area, for the hint after the area letter. */
  const areaActions = (letter: string): string[] => {
    const area = SHORTCUTS_CONFIG.areas.find(
      (entry) => entry.letter === letter,
    )?.area;
    const areaIds = new Set(
      COMMANDS.filter((command) => command.area === area).map(
        (command) => command.id,
      ),
    );
    return selectKeymap(store.getState())
      .filter((binding) => areaIds.has(binding.command) && binding.leader)
      .map((binding) => binding.leader as string)
      .sort();
  };

  const onKeyDown = (event: LayerKeyEvent): void => {
    if (isRecorderTarget(event.target) || isModalTarget(event.target)) return;
    const inText = isTextTarget(event.target);
    const plain =
      !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
    if (phase.kind === "area" || phase.kind === "action") {
      event.preventDefault();
      if (event.code === "Escape") return reset();
      const letter = letterOf(event.code);
      if (!letter) return reset();
      if (phase.kind === "area") {
        if (!AREA_LETTERS.includes(letter)) return reset();
        phase = { kind: "action", area: letter };
        hint(`${leaderLabel} ${letter} · ${areaActions(letter).join(" ")}`);
        return;
      }
      const id = resolveLeader(
        selectKeymap(store.getState()),
        COMMANDS,
        phase.area,
        letter,
      );
      reset();
      if (id) invoke(id);
      return;
    }
    if (event.code === SHORTCUTS_CONFIG.leader.code && plain && !inText) {
      event.preventDefault();
      if (!event.repeat && phase.kind === "idle")
        phase = { kind: "pressed", at: event.timeStamp };
      // Held past the tap: push-to-talk listens until the key comes up.
      else if (
        phase.kind === "pressed" &&
        event.timeStamp - phase.at >= SHORTCUTS_CONFIG.leader.holdMs
      ) {
        phase = { kind: "listening" };
        invoke(LISTEN_COMMAND, { on: true });
      }
      return;
    }
    const chord = chordFromEvent(event, mac);
    if (!chord) return;
    if (
      SHORTCUTS_CONFIG.dismissChords.includes(chord) &&
      isFloatingOpen(event.target)
    )
      return;
    if (
      chord ===
      selectKeymap(store.getState()).find(
        (binding) => binding.command === LISTEN_COMMAND,
      )?.chord
    ) {
      if (inText && !event.metaKey && !event.ctrlKey && !event.altKey) return;
      event.preventDefault();
      if (event.repeat || talking) return;
      talking = event.code;
      invoke(LISTEN_COMMAND, { on: true });
      return;
    }
    if (inText && !event.metaKey && !event.ctrlKey && event.code !== "Escape")
      return;
    const state = store.getState();
    const id = resolveChord(
      selectKeymap(state),
      COMMANDS,
      chord,
      selectFocusedPane(state),
    );
    if (!id) return;
    // Nothing to dismiss: the key stays the page's and no refusal is told.
    if (
      SHORTCUTS_CONFIG.dismissChords.includes(chord) &&
      selectCommandBlock(state, id)
    )
      return;
    event.preventDefault();
    invoke(id);
  };

  const onKeyUp = (event: LayerKeyEvent): void => {
    // A modifier's release stops it too: macOS sends no key up for a key held with ⌘.
    if (talking && (event.code === talking || MODIFIER_CODES.has(event.code))) {
      talking = null;
      invoke(LISTEN_COMMAND, { on: false });
      return;
    }
    if (event.code !== SHORTCUTS_CONFIG.leader.code) return;
    if (phase.kind === "listening") {
      phase = { kind: "idle" };
      invoke(LISTEN_COMMAND, { on: false });
      return;
    }
    if (phase.kind !== "pressed") return;
    const held = event.timeStamp - phase.at;
    if (held < SHORTCUTS_CONFIG.leader.holdMs) {
      phase = { kind: "area" };
      hint(`${leaderLabel} · ${AREA_LETTERS.join(" ")}`);
      return;
    }
    // A hold released before the key repeated: too short to have listened.
    phase = { kind: "idle" };
  };

  return { onKeyDown, onKeyUp, reset };
};

/** The area letter of a command's area, re-exported for the views. */
export { areaLetter };
