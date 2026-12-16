/**
 * The three-dot fold at the end of OHIF's toolbar section (`components/toolbarfold`). Added after
 * every other button of the section, so it stays last: the section's later edits (compare and
 * link) are inserted after "Add key image" and keep the order of the rest.
 */
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import { resolveViewerPaneStrings } from "@/modules/ohifext/strings";
import { DEFAULT_LOCALE } from "@/modules/i18n";

/** What the fold needs of OHIF's toolbar service. */
export interface ToolbarFoldServiceLike {
  addButtons: (buttons: unknown[]) => void;
  updateSection: (section: string, buttonIds: string[]) => void;
}

/**
 * Puts the fold at the end of its section.
 *
 * @param toolbarService - The instance's toolbar service.
 */
export const addToolbarFold = (toolbarService: ToolbarFoldServiceLike) => {
  const { id, uiType, section } = OHIFEXT_CONFIG.toolbarFold;
  const copy = resolveViewerPaneStrings(DEFAULT_LOCALE).toolbarFold;
  toolbarService.addButtons([
    {
      id,
      uiType,
      props: { foldSection: section, label: copy.label, tooltip: copy.hint },
    },
  ]);
  toolbarService.updateSection(section, [id]);
};
