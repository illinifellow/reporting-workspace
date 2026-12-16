/**
 * Dragging a viewport's frame into the report, with no handle on the image: holding the gesture's
 * modifier (`shortcuts/config.yaml` `gestures`, the "Add key image" entry) while pressing on a
 * viewport starts a native drag instead of the mouse tool. The drop carries the viewer instance
 * and viewport (`KEY_IMAGE_DRAG_MIME`); the report captures that viewport where it was dropped.
 */
import { KEY_IMAGE_DRAG_MIME } from "@/modules/keyimage/types";
import { KEY_IMAGE_COMMAND_ID } from "@/modules/ohifext/commands";
import type { StackViewportLike } from "@/modules/ohifext/cornerstone";
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import { SHORTCUTS_CONFIG } from "@/modules/shortcuts/config";

/** The modifier of the drag gesture, from the keyboard scheme. */
const gestureModifier = () => {
  const gesture = SHORTCUTS_CONFIG.gestures.find(
    (entry) => entry.command === KEY_IMAGE_COMMAND_ID,
  );
  if (!gesture)
    throw new Error(
      `shortcuts config: no gesture for ${KEY_IMAGE_COMMAND_ID}; the frame drag has no modifier`,
    );
  return gesture.modifier;
};

/**
 * Tells whether a press holds the gesture's modifier.
 *
 * @param event - The press.
 * @param modifier - `Alt` or `Shift`.
 * @returns True for a primary-button press with that key held.
 */
const isGesturePress = (event: MouseEvent, modifier: "Alt" | "Shift") =>
  event.button === 0 && (modifier === "Alt" ? event.altKey : event.shiftKey);

/**
 * Lets a viewport be dragged into the report.
 *
 * @param viewport - The Cornerstone viewport.
 * @param instanceId - The viewer instance it belongs to (named in the drop).
 * @returns Removes the listeners and any drag preview.
 */
export const attachFrameDrag = (
  viewport: StackViewportLike,
  instanceId: string,
): (() => void) => {
  const { element } = viewport;
  const modifier = gestureModifier();
  let preview: HTMLCanvasElement | null = null;
  // A gesture press arms the drag and never reaches Cornerstone's mouse tools.
  const onPress = (event: MouseEvent) => {
    if (!isGesturePress(event, modifier)) return;
    event.stopPropagation();
    element.draggable = true;
  };
  const disarm = () => {
    element.draggable = false;
    preview?.remove();
    preview = null;
  };
  const onDragStart = (event: DragEvent) => {
    if (!element.draggable || !event.dataTransfer) return;
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData(
      KEY_IMAGE_DRAG_MIME,
      JSON.stringify({ instanceId, viewportId: viewport.id }),
    );
    const shown = viewport.getCanvas();
    const scale = Math.min(
      1,
      OHIFEXT_CONFIG.capture.dragPreviewPx / Math.max(1, shown.width),
    );
    preview = document.createElement("canvas");
    preview.width = Math.max(1, Math.round(shown.width * scale));
    preview.height = Math.max(1, Math.round(shown.height * scale));
    preview
      .getContext("2d")
      ?.drawImage(shown, 0, 0, preview.width, preview.height);
    // The browser snapshots the preview from the page, so it sits off screen rather than hidden.
    Object.assign(preview.style, {
      position: "fixed",
      left: "-10000px",
      top: "0",
    });
    document.body.appendChild(preview);
    event.dataTransfer.setDragImage(
      preview,
      preview.width / 2,
      preview.height / 2,
    );
  };
  element.addEventListener("pointerdown", onPress, true);
  element.addEventListener("mousedown", onPress, true);
  element.addEventListener("dragstart", onDragStart);
  element.addEventListener("dragend", disarm);
  element.addEventListener("pointerup", disarm);
  return () => {
    element.removeEventListener("pointerdown", onPress, true);
    element.removeEventListener("mousedown", onPress, true);
    element.removeEventListener("dragstart", onDragStart);
    element.removeEventListener("dragend", disarm);
    element.removeEventListener("pointerup", disarm);
    disarm();
  };
};
