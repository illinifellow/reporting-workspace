/**
 * The workstation's panes: their ids, in rail order, from the config, and the prior viewer panes.
 *
 * The dock knows panes as opaque strings; the host (this module) names them. Every pane is a
 * peer: same controls, same states (open or closed, expanded or collapsed, docked or in its own
 * window). Besides the configured panes, a case opened with one viewer per study adds a viewer
 * pane per prior (`viewer-prior-1`, `viewer-prior-2`, …), of the viewer's family: it shares the
 * viewer's name, copy and chords.
 */
import { WORKSTATION_CONFIG } from "@/modules/workstation/config";

/** A configured pane: the rail's rows, each with its own copy. */
export type BasePaneId = "worklist" | "viewer" | "report" | "voice";

/** The viewer pane of a prior study, numbered from 1 in the case's prior order. */
export type PriorViewerPaneId = `viewer-prior-${number}`;

/** A pane id. */
export type PaneId = BasePaneId | PriorViewerPaneId;

/** Every configured pane, in rail order. */
export const PANE_IDS: readonly BasePaneId[] = WORKSTATION_CONFIG.panes.map(
  (pane) => pane.id,
);

/** Panes shown only while a case is open (the welcome screen stands in their place). */
export const CASE_PANES: readonly BasePaneId[] = WORKSTATION_CONFIG.panes
  .filter((pane) => pane.needsCase)
  .map((pane) => pane.id);

/** Most prior viewer panes a case opens. */
export const MAX_PRIOR_VIEWER_PANES = WORKSTATION_CONFIG.maxPriorViewerPanes;

const PRIOR_VIEWER_PANE = /^viewer-prior-([1-9])$/;

/**
 * The viewer pane of a prior.
 *
 * @param position - 1-based position of the prior in the case.
 * @returns `viewer-prior-<position>`.
 * @throws {Error} When the position is outside 1 to {@link MAX_PRIOR_VIEWER_PANES}.
 */
export const priorViewerPaneId = (position: number): PriorViewerPaneId => {
  if (
    !Number.isInteger(position) ||
    position < 1 ||
    position > MAX_PRIOR_VIEWER_PANES
  )
    throw new Error(
      `A prior viewer pane is numbered 1 to ${MAX_PRIOR_VIEWER_PANES}, received ${position}`,
    );
  return `viewer-prior-${position}`;
};

/**
 * The prior position of a prior viewer pane.
 *
 * @param pane - Any pane.
 * @returns 1-based position, or `null` for a configured pane.
 */
export const priorPositionOf = (pane: PaneId): number | null => {
  const match = PRIOR_VIEWER_PANE.exec(pane);
  return match ? Number(match[1]) : null;
};

/**
 * The configured pane whose name, copy and chords a pane uses.
 *
 * @param pane - Any pane.
 * @returns `viewer` for a prior viewer pane, else the pane itself.
 */
export const paneFamily = (pane: PaneId): BasePaneId =>
  priorPositionOf(pane) === null ? (pane as BasePaneId) : "viewer";

/** Panes closed on a first visit. */
export const DEFAULT_CLOSED_PANES: readonly BasePaneId[] =
  WORKSTATION_CONFIG.panes.filter((pane) => pane.closed).map((pane) => pane.id);

/**
 * Narrows a value to a pane id.
 *
 * @param candidate - Anything.
 * @returns True for a configured pane id or a prior viewer pane id.
 */
export const isPaneId = (candidate: unknown): candidate is PaneId =>
  typeof candidate === "string" &&
  ((PANE_IDS as readonly string[]).includes(candidate) ||
    PRIOR_VIEWER_PANE.test(candidate));
