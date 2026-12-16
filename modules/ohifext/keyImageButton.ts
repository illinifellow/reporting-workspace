/**
 * "Add key image" as a button of OHIF's own toolbar: its glyph and its words in the workstation's
 * accent (`components/labelbutton`), at the head of the primary section.
 *
 * Its label and hint come from the command copy of the default locale (OHIF's toolbar has no
 * locale of the workspace's); a press asks the platform to run the `viewer.keyImage` command,
 * which keeps the button, the chord, the palette and voice on one path.
 */
import { KEY_IMAGE_COMMAND_ID } from "@/modules/ohifext/commands";
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import { resolveCommandStrings } from "@/modules/command/strings";
import { DEFAULT_LOCALE } from "@/modules/i18n";
import { SHORTCUTS_CONFIG } from "@/modules/shortcuts/config";

/** What the button needs of OHIF's toolbar service. */
export interface ToolbarServiceLike {
  addButtons: (buttons: unknown[]) => void;
  updateSection: (section: string, buttonIds: string[]) => void;
}

/**
 * The button's hint: the command's title, then its drag gesture when it has one.
 *
 * @returns E.g. `Add the current slice to the report as a key image · Alt+drag an image into the
 *   report`.
 */
export const keyImageButtonHint = (): string => {
  const strings = resolveCommandStrings(DEFAULT_LOCALE);
  const gesture = SHORTCUTS_CONFIG.gestures.find(
    (entry) => entry.command === KEY_IMAGE_COMMAND_ID,
  );
  const title = strings.titles[KEY_IMAGE_COMMAND_ID];
  return gesture
    ? `${title} · ${strings.gesture.replace("{modifier}", gesture.modifier)}`
    : title;
};

/**
 * Puts the button into an instance's toolbar.
 *
 * @param toolbarService - The instance's toolbar service.
 * @param onPress - Called on a press; the adapter turns it into a platform event.
 */
export const addKeyImageButton = (
  toolbarService: ToolbarServiceLike,
  onPress: () => void,
) => {
  const { id, icon, section, uiType } = OHIFEXT_CONFIG.keyImageButton;
  toolbarService.addButtons([
    {
      id,
      uiType,
      props: {
        icon,
        label:
          resolveCommandStrings(DEFAULT_LOCALE).short[KEY_IMAGE_COMMAND_ID],
        tooltip: keyImageButtonHint(),
        commands: onPress,
        evaluate: "evaluate.action",
      },
    },
  ]);
  toolbarService.updateSection(section, [id]);
};
