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
  /** Accessible name of the toolbar. */
  toolbar: string;
  loading: string;
  failed: { title: string; body: string };
  noStudy: { title: string; body: string };
}

/** Resolver of the viewer pane copy. */
export const resolveViewerPaneStrings = defineStrings<ViewerPaneStrings>(
  rawStrings,
  "modules/ohifext/strings.yaml",
);
