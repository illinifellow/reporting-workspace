/**
 * Which viewer panes a case opens and what each one shows, by the reader's Multiviewer setting.
 *
 * - Multiviewer off: one viewer pane (`viewer`) with the target and every prior in its study list.
 * - Multiviewer on: one pane per study, the target in `viewer`, each prior in `viewer-prior-<n>` in
 *   the case's prior order.
 *
 * A viewer pane's id is also the id of the OHIF instance it runs. Pure: the pane component and the
 * bridge both read it.
 */
import type { ViewerStudy } from "@/modules/ohifext/reducer";
import { SETTINGS_CONFIG, type Preferences } from "@/modules/settings/config";
import {
  MAX_PRIOR_VIEWER_PANES,
  priorPositionOf,
  priorViewerPaneId,
  type PaneId,
} from "@/modules/workstation/panes";
import type { GridSize } from "@/modules/ohifext/hanging";

/**
 * The viewer panes of a case.
 *
 * @param studies - The case's studies.
 * @param multiviewer - The Multiviewer setting.
 * @returns `["viewer"]`, plus one pane per prior (at most {@link MAX_PRIOR_VIEWER_PANES}) when
 *   Multiviewer is on.
 */
export const viewerPanesOf = (
  studies: readonly ViewerStudy[],
  multiviewer: boolean,
): PaneId[] => {
  const priors = studies.filter((study) => study.role === "prior");
  return [
    "viewer",
    ...(multiviewer
      ? priors
          .slice(0, MAX_PRIOR_VIEWER_PANES)
          .map((_, index) => priorViewerPaneId(index + 1))
      : []),
  ];
};

/**
 * The studies a viewer pane shows.
 *
 * @param pane - A viewer pane.
 * @param studies - The case's studies.
 * @param multiviewer - The Multiviewer setting.
 * @returns StudyInstanceUIDs, the pane's own study first; empty for a pane the case does not open
 *   (a prior pane with Multiviewer off, or past the case's priors).
 */
export const studiesOfPane = (
  pane: PaneId,
  studies: readonly ViewerStudy[],
  multiviewer: boolean,
): string[] => {
  const target = studies.find((study) => study.role === "target");
  const priors = studies.filter((study) => study.role === "prior");
  const position = priorPositionOf(pane);
  if (position === null) {
    if (pane !== "viewer" || !target) return [];
    return [
      target.studyInstanceUid,
      ...(multiviewer ? [] : priors.map((study) => study.studyInstanceUid)),
    ];
  }
  const prior = multiviewer ? priors[position - 1] : undefined;
  return prior ? [prior.studyInstanceUid] : [];
};

/**
 * The grid a viewer pane opens with.
 *
 * @param pane - A viewer pane.
 * @param preferences - The reader's viewer preferences.
 * @returns The target layout for the target's pane and, while one layout is used everywhere, for
 *   prior panes too; else the prior layout. An unknown layout id falls back to one viewport.
 */
export const gridOfPane = (
  pane: PaneId,
  preferences: Preferences["viewer"],
): GridSize => {
  const id =
    priorPositionOf(pane) === null || preferences.useLayoutEverywhere
      ? preferences.targetLayout
      : preferences.priorLayout;
  const layout = SETTINGS_CONFIG.layouts[id];
  return layout
    ? { rows: layout.rows, columns: layout.columns }
    : { rows: 1, columns: 1 };
};
