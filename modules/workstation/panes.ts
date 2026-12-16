/**
 * The workstation's panes: their ids, in rail order, from the config.
 *
 * The dock knows panes as opaque strings; the host (this module) names them. Every pane is a
 * peer: same controls, same states (open or closed, expanded or collapsed, docked or in its own
 * window).
 */
import { WORKSTATION_CONFIG } from "@/modules/workstation/config";

/** A pane id. */
export type PaneId = "worklist" | "viewer" | "report" | "voice";

/** Every pane, in rail order. */
export const PANE_IDS: readonly PaneId[] = WORKSTATION_CONFIG.panes.map(
  (pane) => pane.id,
);

/** Panes closed on a first visit. */
export const DEFAULT_CLOSED_PANES: readonly PaneId[] = WORKSTATION_CONFIG.panes
  .filter((pane) => pane.closed)
  .map((pane) => pane.id);

/**
 * Narrows a value to a pane id.
 *
 * @param candidate - Anything.
 * @returns True for a configured pane id.
 */
export const isPaneId = (candidate: unknown): candidate is PaneId =>
  typeof candidate === "string" &&
  (PANE_IDS as readonly string[]).includes(candidate);
