/**
 * The OHIF customizations of the workspace's viewer, for OHIF's app config: the corner text
 * (`cornerText.ts`), the series panel's study rows (`studyHeader.tsx`), the slice scrollbar variant,
 * the top-left viewport actions, the window-level text, the layout menu's advanced presets and the
 * header's undo and redo (`config.yaml` `viewport`), and the window presets per modality
 * (`config.yaml` `windowPresets`, names from `strings.yaml`).
 */
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import { buildCornerTextCustomization } from "@/modules/ohifext/cornerText";
import { resolveViewerPaneStrings } from "@/modules/ohifext/strings";
import { CaseStudyHeader } from "@/modules/ohifext/studyHeader";
import { DEFAULT_LOCALE } from "@/modules/i18n";

/**
 * The window presets in OHIF's shape: per modality, `{ id, description, window, level }` with the
 * values as strings, the way OHIF's own defaults are written.
 *
 * @returns Presets by modality.
 */
export const buildWindowPresets = () => {
  const names = resolveViewerPaneStrings(DEFAULT_LOCALE).windowPresets;
  return Object.fromEntries(
    Object.entries(OHIFEXT_CONFIG.windowPresets).map(([modality, presets]) => [
      modality,
      presets.map(({ id, window, level }) => ({
        id,
        description: names[id] ?? id,
        window: String(window),
        level: String(level),
      })),
    ]),
  );
};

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
    { "cornerstone.windowLevelPresets": { $merge: buildWindowPresets() } },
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
