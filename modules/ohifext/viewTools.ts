/**
 * The toolbar's view toggles of one OHIF instance, after "Add key image":
 * - compare: in the toolbar while the viewer holds a prior of the same region; a press asks the platform,
 *   which hangs the prior beside the study (`sagas/`) and says back whether it does;
 * - slice link: scrolls the series on screen together (OHIF's image slice synchronizer), shown with
 *   compare and usable while comparing;
 * - cine: steps the active viewport through its series, wrapping at the end, until pressed again.
 * Each is an OHIF tool button whose look follows its state through OHIF's evaluate step.
 */
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import { resolveViewerPaneStrings } from "@/modules/ohifext/strings";
import { registerViewIcons } from "@/modules/ohifext/viewIcons";
import { DEFAULT_LOCALE } from "@/modules/i18n";

/** OHIF's slice synchronizer group, the one its own toolbar toggles. */
const SLICE_SYNC_ID = "IMAGE_SLICE_SYNC";

/** What the toggles need of OHIF. */
export interface ViewToolsServices {
  toolbarService: {
    addButtons: (buttons: unknown[]) => void;
    updateSection: (section: string, buttonIds: string[]) => void;
    refreshToolbarState: (props: object) => void;
    getButtonSection: (section: string) => { id: string }[];
    clearButtonSection: (section: string) => void;
  };
  viewportGridService: { getActiveViewportId: () => string | null };
  cornerstoneViewportService: {
    getCornerstoneViewport: (viewportId: string) =>
      | {
          scroll?: (delta: number, debounce: boolean, loop: boolean) => void;
          getImageIds?: () => string[];
        }
      | undefined;
  };
  syncGroupService: {
    getSynchronizer: (id: string) => { isDisabled: () => boolean } | undefined;
  };
}

/** The toggles of one instance. */
export interface ViewTools {
  /**
   * @param state - Whether compare is offered and whether the prior hangs beside the study.
   */
  showComparison: (state: { available: boolean; active: boolean }) => void;
  /** Stops cine. */
  release: () => void;
}

/**
 * Puts the toggles into an instance's toolbar.
 *
 * @param services - The instance's OHIF services.
 * @param runCommand - Runs an OHIF command of the instance.
 * @param onCompare - Called on a compare press; the platform answers with `showComparison`.
 * @returns The instance's toggles.
 */
export const addViewTools = (
  services: ViewToolsServices,
  runCommand: (name: string, options?: unknown) => unknown,
  onCompare: () => void,
): ViewTools => {
  registerViewIcons();
  const { compare, link, cine, cineStepMs } = OHIFEXT_CONFIG.viewTools;
  const copy = resolveViewerPaneStrings(DEFAULT_LOCALE).viewTools;
  const { section } = OHIFEXT_CONFIG.keyImageButton;
  let comparison = { available: false, active: false };
  let cineTimer: ReturnType<typeof setInterval> | null = null;
  const refresh = () => services.toolbarService.refreshToolbarState({});
  const isLinked = () => {
    const synchronizer =
      services.syncGroupService.getSynchronizer(SLICE_SYNC_ID);
    return Boolean(synchronizer && !synchronizer.isDisabled());
  };
  const toggleLink = () =>
    runCommand("toggleSynchronizer", {
      type: "imageSlice",
      syncId: SLICE_SYNC_ID,
    });
  const stepActiveViewport = () => {
    const viewportId = services.viewportGridService.getActiveViewportId();
    const viewport = viewportId
      ? services.cornerstoneViewportService.getCornerstoneViewport(viewportId)
      : undefined;
    if ((viewport?.getImageIds?.().length ?? 0) > 1)
      viewport?.scroll?.(1, false, true);
  };
  const stopCine = () => {
    if (cineTimer) clearInterval(cineTimer);
    cineTimer = null;
  };
  // Compare and link stand right after "Add key image" while a prior can be compared, and leave the
  // section otherwise (the section is rebuilt through the toolbar service, keeping its order).
  const placeComparisonButtons = (available: boolean) => {
    const ids = services.toolbarService
      .getButtonSection(section)
      .map((button) => button.id)
      .filter((id) => id !== compare.id && id !== link.id);
    const at = ids.indexOf(cine.id);
    if (available) ids.splice(at < 0 ? ids.length : at, 0, compare.id, link.id);
    services.toolbarService.clearButtonSection(section);
    services.toolbarService.updateSection(section, ids);
  };
  services.toolbarService.addButtons([
    {
      id: compare.id,
      uiType: "ohif.toolButton",
      props: {
        icon: compare.icon,
        label: copy.compare,
        tooltip: copy.compare,
        commands: onCompare,
        evaluate: () => ({ isActive: comparison.active }),
      },
    },
    {
      id: link.id,
      uiType: "ohif.toolButton",
      props: {
        icon: link.icon,
        label: copy.unlinked,
        tooltip: copy.unlinked,
        commands: () => {
          toggleLink();
          refresh();
        },
        evaluate: () => {
          const linked = isLinked();
          return {
            isActive: linked,
            disabled: !comparison.active,
            icon: linked ? link.iconLinked : link.icon,
            tooltip: !comparison.active
              ? copy.linkUnavailable
              : linked
                ? copy.linked
                : copy.unlinked,
          };
        },
      },
    },
    {
      id: cine.id,
      uiType: "ohif.toolButton",
      props: {
        icon: cine.icon,
        label: copy.cinePlay,
        tooltip: copy.cinePlay,
        commands: () => {
          if (cineTimer) stopCine();
          else cineTimer = setInterval(stepActiveViewport, cineStepMs);
          refresh();
        },
        evaluate: () => ({
          isActive: cineTimer !== null,
          icon: cineTimer ? cine.iconPlaying : cine.icon,
          tooltip: cineTimer ? copy.cinePause : copy.cinePlay,
        }),
      },
    },
  ]);
  services.toolbarService.updateSection(section, [cine.id]);
  return {
    showComparison: (state) => {
      if (comparison.active && !state.active && isLinked()) toggleLink();
      if (state.available !== comparison.available)
        placeComparisonButtons(state.available);
      comparison = state;
      refresh();
    },
    release: stopCine,
  };
};
