/**
 * Selectors of the `viewer` slice.
 */
import { createSelector } from "@reduxjs/toolkit";
import type { ViewerTool } from "@/modules/ohifext/handle";
import type { ViewerStudy } from "@/modules/ohifext/reducer";
import { selectPreferences } from "@/modules/settings/selectors";
import type { RootState } from "@/store/state";

/** Mouse tool of a viewer with no choice yet (OHIF's default primary tool). */
export const DEFAULT_VIEWER_TOOL: ViewerTool = "windowLevel";

/** @returns Level maps by SeriesInstanceUID (level labels and key image captions). */
export const selectLevelMaps = (state: RootState) =>
  state.viewer.data.levelMaps;

/** @returns Whether the level labels are drawn. */
export const selectLevelsVisible = (state: RootState) =>
  state.viewer.ui.levelsVisible;

/** @returns The open case's studies, target first. */
export const selectViewerStudies = (state: RootState) =>
  state.viewer.data.studies;

/** @returns The case the studies belong to, or `null`. */
export const selectViewerCaseId = (state: RootState) =>
  state.viewer.data.caseId;

/** @returns Running viewer instances by id. */
export const selectViewerInstances = (state: RootState) =>
  state.viewer.data.instances;

/**
 * @param state - Root state.
 * @param instanceId - Viewer instance id.
 * @returns Whether that viewer runs and has drawn its hanging or failed; `false` while it starts.
 */
export const selectViewerSettled = (state: RootState, instanceId: string) =>
  state.viewer.data.instances[instanceId]?.settled ?? false;

/** @returns The viewer of the last focus, or `null` when none runs. */
export const selectActiveInstanceId = (state: RootState) =>
  state.viewer.data.activeInstanceId;

/** @returns Whether a viewer runs that the `viewer.*` commands can act on. */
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
