/**
 * Selectors of the `viewer` slice.
 */
import { createSelector } from "@reduxjs/toolkit";
import type { ViewerSeries, ViewerTool } from "@/modules/ohifext/handle";
import type { ViewerStudy } from "@/modules/ohifext/reducer";
import { selectPreferences } from "@/modules/settings/selectors";
import type { RootState } from "@/store/state";

/** Mouse tool of a viewer with no choice yet (OHIF's default primary tool). */
export const DEFAULT_VIEWER_TOOL: ViewerTool = "windowLevel";

/**
 * @param state - Root state.
 * @returns Level maps by SeriesInstanceUID (level labels and key image captions).
 */
export const selectLevelMaps = (state: RootState) =>
  state.viewer.data.levelMaps;

/**
 * @param state - Root state.
 * @returns Whether the level labels are drawn.
 */
export const selectLevelsVisible = (state: RootState) =>
  state.viewer.ui.levelsVisible;

/**
 * @param state - Root state.
 * @returns The open case's studies, target first.
 */
export const selectViewerStudies = (state: RootState) =>
  state.viewer.data.studies;

/**
 * @param state - Root state.
 * @returns The case the studies belong to, or `null`.
 */
export const selectViewerCaseId = (state: RootState) =>
  state.viewer.data.caseId;

/**
 * @param state - Root state.
 * @returns Running viewer instances by id.
 */
export const selectViewerInstances = (state: RootState) =>
  state.viewer.data.instances;

/**
 * @param state - Root state.
 * @param instanceId - Viewer instance id.
 * @returns Whether that viewer runs and has drawn its hanging or failed; `false` while it starts.
 */
export const selectViewerSettled = (state: RootState, instanceId: string) =>
  state.viewer.data.instances[instanceId]?.settled ?? false;

/**
 * @param state - Root state.
 * @returns The viewer of the last focus, or `null` when none runs.
 */
export const selectActiveInstanceId = (state: RootState) =>
  state.viewer.data.activeInstanceId;

/**
 * @param state - Root state.
 * @returns Whether a viewer runs that the `viewer.*` commands can act on.
 */
export const selectViewerReady = (state: RootState) =>
  state.viewer.data.activeInstanceId !== null;

/**
 * @param state - Root state.
 * @param instanceId - Viewer instance id.
 * @returns The instance's mouse tool.
 */
export const selectViewerTool = (
  state: RootState,
  instanceId: string,
): ViewerTool => state.viewer.ui.tools[instanceId] ?? DEFAULT_VIEWER_TOOL;

/** The target study, or `null` before the case is read. */
export const selectTargetStudy = createSelector(
  [selectViewerStudies],
  (studies): ViewerStudy | null =>
    studies.find((study) => study.role === "target") ?? null,
);

/** The prior studies, newest first as the case lists them. */
export const selectPriorStudies = createSelector(
  [selectViewerStudies],
  (studies) => studies.filter((study) => study.role === "prior"),
);

/** StudyInstanceUIDs of the priors. */
export const selectPriorStudyUids = createSelector(
  [selectPriorStudies],
  (priors) => priors.map((study) => study.studyInstanceUid),
);

/**
 * Prior studies a running viewer has loaded series of: the priors the reader was shown during the
 * read (the read fact's `priorsViewed` at Sign).
 */
export const selectPriorsShown = createSelector(
  [selectPriorStudyUids, (state: RootState) => state.viewer.data.instances],
  (priorUids, instances) =>
    priorUids.filter((uid) =>
      Object.values(instances).some((instance) =>
        instance.series.some((series) => series.studyInstanceUid === uid),
      ),
    ).length,
);

/**
 * The active viewer's image, for the status bar and the pane title: series description, image
 * number and count.
 */
export const selectActiveImage = createSelector(
  [selectViewerInstances, selectActiveInstanceId],
  (instances, activeInstanceId) => {
    const instance = activeInstanceId ? instances[activeInstanceId] : undefined;
    const image = instance?.image;
    if (!instance || !image) return null;
    const series = instance.series.find(
      (entry) => entry.seriesInstanceUid === image.seriesInstanceUid,
    );
    return {
      description: series?.description ?? "",
      imageNumber: image.imageIndex + 1,
      imageCount: image.imageCount,
    };
  },
);

/**
 * @param state - Root state.
 * @returns Whether viewers show the prior beside the target: the reader's stored compare
 *   preference, the same for every viewer and every case.
 */
export const selectComparing = (state: RootState) =>
  selectPreferences(state).viewer.autoCompare;

/**
 * @param state - Root state.
 * @returns The prior the reader chose to compare with, or `null` for the default one.
 */
export const selectComparePriorUid = (state: RootState) =>
  state.viewer.ui.comparePriorUid;

/** What the viewer commands with arguments check and offer (the command context's `viewer`). */
export interface ViewerFacts {
  /** Images of the series in the active viewport; `0` before one is shown. */
  imageCount: number;
  /**
   * Series of the study the active viewport shows (before an image is shown, the target when the
   * viewer loaded it, else its first study), the ones "show the axial T2" picks from.
   */
  series: readonly ViewerSeries[];
  /** The case's priors, newest first. */
  priors: readonly ViewerStudy[];
  /** Whether each prior opens in a viewer pane of its own (Multiviewer). */
  multiviewer: boolean;
}

/** The viewer facts of the active viewer, memoised. */
export const selectViewerFacts = createSelector(
  [
    selectViewerInstances,
    selectActiveInstanceId,
    selectTargetStudy,
    selectPriorStudies,
    (state: RootState) => selectPreferences(state).viewer.multiviewer,
  ],
  (instances, activeInstanceId, target, priors, multiviewer): ViewerFacts => {
    const instance = activeInstanceId ? instances[activeInstanceId] : undefined;
    const shown = instance?.series.find(
      (entry) => entry.seriesInstanceUid === instance.image?.seriesInstanceUid,
    );
    const hasTarget = instance?.series.some(
      (entry) => entry.studyInstanceUid === target?.studyInstanceUid,
    );
    const studyUid =
      shown?.studyInstanceUid ??
      (hasTarget
        ? target?.studyInstanceUid
        : instance?.series[0]?.studyInstanceUid);
    return {
      imageCount: instance?.image?.imageCount ?? 0,
      series:
        instance?.series.filter(
          (entry) => entry.studyInstanceUid === studyUid,
        ) ?? [],
      priors,
      multiviewer,
    };
  },
);
