/**
 * Copy of the viewer panes, resolved per locale (see `strings.yaml`).
 */
import { defineStrings } from "@/modules/i18n";
import rawStrings from "@/modules/ohifext/strings.yaml";

/** Viewer pane copy of one locale. */
export interface ViewerPaneStrings {
  /** Title fact of the target's pane. */
  current: string;
  /** Title fact of a prior's pane, `{date}` the study date. */
  prior: string;
  /** Title fact of the image on screen: `{series}`, `{index}`, `{count}`. */
  image: string;
  failed: { title: string; body: string };
  noStudy: { title: string; body: string };
  /** Study rows of the series panel: role chip words and the locale dates are written in. */
  studyHeader: { target: string; prior: string };
  /** Hints of the toolbar's compare and slice link toggles, per state. */
  viewTools: {
    compare: string;
    linked: string;
    unlinked: string;
    linkUnavailable: string;
  };
  /** Names of the window presets by id (`config.yaml` `windowPresets`). */
  windowPresets: Record<string, string>;
  /** Name and hint of the toolbar's three-dot menu of folded tools. */
  toolbarFold: { label: string; hint: string };
}

/** Resolver of the viewer pane copy. */
export const resolveViewerPaneStrings = defineStrings<ViewerPaneStrings>(
  rawStrings,
  "modules/ohifext/strings.yaml",
);
