/**
 * "Add key image" over every viewport: a {@link ViewportAction} centred at the bottom of the
 * viewport's image, so the reader sees which image a press adds.
 *
 * Mounted into the Cornerstone viewport element beside the level labels layer, as its own React
 * root, when Cornerstone enables the viewport, and removed when it disables it. A key image is
 * rendered offscreen from the viewport's data, so the action is never part of the captured frame.
 * Its words and hint come from the command copy of the default locale (the viewer has no locale of
 * the workspace's); a press asks the platform to run the `viewer.keyImage` command for this viewport,
 * which keeps the button, the chord, the palette and voice on one path.
 */
import { createRoot } from "react-dom/client";
import { LuImagePlus } from "react-icons/lu";
import { ViewportAction } from "@/modules/ohifext/components/viewportaction";
import { KEY_IMAGE_COMMAND_ID } from "@/modules/ohifext/commands";
import styles from "@/modules/ohifext/overlay.module.scss";
import { resolveCommandStrings } from "@/modules/command/strings";
import { DEFAULT_LOCALE } from "@/modules/i18n";
import { SHORTCUTS_CONFIG } from "@/modules/shortcuts/config";

/** An attached button. */
export interface KeyImageButton {
  /**
   * Makes the button available or not.
   *
   * @param reason - Why "Add key image" cannot run now (shown as the hint); `null` when it can.
   */
  setBlocked: (reason: string | null) => void;
  /** Removes the button. */
  detach: () => void;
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
 * Puts the button over a viewport.
 *
 * @param element - The Cornerstone viewport element.
 * @param onPress - Called on a press while available; the adapter turns it into a platform event
 *   naming this viewport.
 * @param reason - Why the button is unavailable at mount; `null` when available.
 * @returns The button.
 */
export const attachKeyImageButton = (
  element: HTMLElement,
  onPress: () => void,
  reason: string | null,
): KeyImageButton => {
  const host = document.createElement("div");
  host.className = styles.action;
  element.appendChild(host);
  // The viewport's overlays (corner text, tools) are siblings of its element, so the pointer over
  // them leaves the element: the whole viewport frame is what counts as over the viewport.
  const frame = element.parentElement ?? element;
  frame.classList.add(styles.actionFrame);
  const root = createRoot(host);
  const label =
    resolveCommandStrings(DEFAULT_LOCALE).short[KEY_IMAGE_COMMAND_ID];
  const hint = keyImageButtonHint();
  const render = (blocked: string | null) =>
    root.render(
      <ViewportAction
        icon={LuImagePlus}
        label={label}
        hint={blocked ?? hint}
        disabled={blocked !== null}
        onPress={onPress}
      />,
    );
  render(reason);
  return {
    setBlocked: render,
    detach: () => {
      host.remove();
      // Cornerstone disables a viewport while OHIF renders; the root is unmounted after that render.
      queueMicrotask(() => root.unmount());
    },
  };
};
