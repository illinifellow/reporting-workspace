/**
 * The OHIF customizations of the workspace's viewer, for OHIF's app config: the corner text
 * (`cornerText.ts`), the series panel's study rows (`studyHeader.tsx`), the slice scrollbar variant,
 * the top-left viewport actions, the window-level text, the layout menu's advanced presets and the
 * header's undo and redo (`config.yaml` `viewport`).
 */
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import { buildCornerTextCustomization } from "@/modules/ohifext/cornerText";
import { CaseStudyHeader } from "@/modules/ohifext/studyHeader";

/** OHIF's toolbar section of the viewport's top-left action menu. */
const TOP_LEFT_ACTIONS_SECTION = "viewportActionMenu.topLeft";

/**
 * Builds the viewer's customizations.
 *
 * @returns Entries for OHIF's `customizationService` app config, applied in order.
 */
export const buildViewerCustomizations = () => {
  const {
    sliceScrollbar,
    topLeftActions,
    windowLevelText,
    advancedLayouts,
    undoRedo,
  } = OHIFEXT_CONFIG.viewport;
  return [
    buildCornerTextCustomization(),
    { "studyBrowser.studyHeader": { $set: CaseStudyHeader } },
    { "viewportScrollbar.variant": { $set: sliceScrollbar } },
    { "viewerHeader.undoRedo": { $set: undoRedo } },
    {
      "cornerstone.toolbarSections": {
        $merge: { [TOP_LEFT_ACTIONS_SECTION]: topLeftActions },
      },
    },
    ...(windowLevelText
      ? []
      : [{ "viewportOverlay.bottomLeft": { $set: [] } }]),
    ...(advancedLayouts
      ? []
      : [{ "layoutSelector.advancedPresetGenerator": { $set: () => [] } }]),
  ];
};
