/**
 * Workstation copy, resolved per locale (see `strings.yaml`).
 */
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
  dock: {
    dragToMove: string;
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
    preferences: string;
    expand: string;
    collapse: string;
    search: string;
    stats: string;
    sync: string;
    settings: string;
    voice: string;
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
  };
  welcome: {
    wordmark: string;
    greetingMorning: string;
    greetingAfternoon: string;
    greetingEvening: string;
    prompt: string;
    shortcutsTitle: string;
  };
  placeholders: Record<BasePaneId, EmptyCopy>;
  popped: { title: string; body: string; returnPane: string; raise: string };
  sync: {
    title: string;
    allSaved: string;
    lastSync: string;
    neverSynced: string;
    empty: string;
    retryNow: string;
    retryHint: string;
    retryDisabled: string;
    close: string;
  };
  stats: { title: string; emptyTitle: string; emptyBody: string };
  window: { returnPane: string };
}

/** Resolver of the workstation copy. */
export const resolveWorkstationStrings = defineStrings<WorkstationStrings>(
  rawStrings,
  "modules/workstation/strings.yaml",
);
