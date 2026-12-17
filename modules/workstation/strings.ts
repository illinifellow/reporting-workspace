/**
 * Workstation copy, resolved per locale (see `strings.yaml`).
 */
import type { AttentionReason } from "@/modules/attention/reducer";
import { defineStrings } from "@/modules/i18n";
import rawStrings from "@/modules/workstation/strings.yaml";
import type { BasePaneId } from "@/modules/workstation/panes";

/** A title-and-body pair of an empty state. */
interface EmptyCopy {
  title: string;
  body: string;
}

/** Workstation copy of one locale. */
export interface WorkstationStrings {
  panes: Record<BasePaneId, string>;
  paneHints: Record<BasePaneId, string>;
  lock: { title: string; body: string; takeOver: string };
  reader: { heading: string; message: string; retry: string };
  dock: {
    dragToMoveHint: string;
    minifyPane: string;
    minifyPaneHint: string;
    restorePane: string;
    restorePaneHint: string;
    railHint: string;
    close: string;
    closeHint: string;
    popOut: string;
    popOutHint: string;
    returnPane: string;
    returnPaneHint: string;
  };
  rail: {
    workspace: string;
    expand: string;
    collapse: string;
    search: string;
    stats: string;
    sync: string;
    settings: string;
    /** The theme switch: the app to the other theme. */
    theme: string;
    /** The microphone: listening for a spoken command. */
    listen: string;
    listening: string;
    /** The Sync item's hint per mark (`selectSyncMark`). */
    syncStates: Record<
      "saved" | "sending" | "waiting" | "failed" | "offline",
      string
    >;
    states: Record<
      "open" | "collapsed" | "closed" | "popped" | "focused" | "empty",
      string
    >;
    actions: Record<
      "collapse" | "expand" | "close" | "show" | "popOut" | "returnPane",
      string
    >;
    menu: string;
    avatarHint: string;
    /** The dot on a closed pane's icon, per reason the pane asks for attention. */
    attention: Record<AttentionReason, string>;
  };
  welcome: {
    wordmark: string;
    greetingMorning: string;
    greetingAfternoon: string;
    greetingEvening: string;
    prompt: string;
    casePrompt: string;
    casePromptUnnamed: string;
    shortcutsTitle: string;
    missingTitle: string;
    missingMessage: string;
  };
  placeholders: Record<BasePaneId, EmptyCopy>;
  popped: { title: string; body: string; returnPane: string; raise: string };
  sync: {
    title: string;
    allSaved: string;
    savedAt: string;
    waiting: string;
    failed: string;
    offline: string;
    discardRefused: string;
    discardRefusedHint: string;
    close: string;
    /** "{what} · {subject}" line of one change. */
    entry: string;
    /** When a change was made: today ({time}), or another day ({day}, {time}). */
    madeToday: string;
    madeOn: string;
    /** How many times a change was tried. */
    attempts: string;
    discard: string;
    discardHint: string;
    openCase: string;
    keep: string;
    confirmTitle: string;
    /** What a change is, by journal kind. */
    kinds: Record<string, string>;
    /** A number a change carries, by journal kind (`{minutes}` of reading time). */
    details: Record<string, string>;
    /** What a discard loses, by journal kind (asked for the outbox's `confirmDiscardKinds`). */
    consequences: Record<string, string>;
    /** Where a change is, by journal state. */
    states: Record<string, string>;
    /** Why the server did not take a change, by error code, else by `status5xx`, `status4xx`, `network`. */
    reasons: Record<string, string>;
  };
  window: { returnPane: string; noCase: string };
}

/** Resolver of the workstation copy. */
export const resolveWorkstationStrings = defineStrings<WorkstationStrings>(
  rawStrings,
  "modules/workstation/strings.yaml",
);
