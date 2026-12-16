/**
 * Dragging a frame into the report with the gesture's modifier and no handle on the image. Breaks
 * if a plain press stops reaching the mouse tools, a modifier press reaches them, or the drop does
 * not name the viewer and viewport.
 */
import { KEY_IMAGE_DRAG_MIME } from "@/modules/keyimage/types";
import type { StackViewportLike } from "@/modules/ohifext/cornerstone";
import { attachFrameDrag } from "@/modules/ohifext/frameDrag";

const setup = () => {
  const element = document.createElement("div");
  const canvas = document.createElement("canvas");
  element.appendChild(canvas);
  document.body.appendChild(element);
  const viewport = {
    id: "viewport-1",
    element,
    getCanvas: () => canvas,
  } as unknown as StackViewportLike;
  const toolPresses = jest.fn();
  canvas.addEventListener("pointerdown", toolPresses);
  const release = attachFrameDrag(viewport, "viewer");
  return { element, canvas, toolPresses, release };
};

const press = (target: Element, altKey: boolean) =>
  target.dispatchEvent(
    new MouseEvent("pointerdown", { bubbles: true, button: 0, altKey }),
  );

describe("attachFrameDrag", () => {
  it("leaves a plain press to the mouse tools", () => {
    const { element, canvas, toolPresses, release } = setup();
    press(canvas, false);
    expect(toolPresses).toHaveBeenCalledTimes(1);
    expect(element.draggable).toBe(false);
    release();
  });

  it("turns an Alt press into a drag that names the viewer and viewport", () => {
    const { element, canvas, toolPresses, release } = setup();
    press(canvas, true);
    expect(toolPresses).not.toHaveBeenCalled();
    expect(element.draggable).toBe(true);
    const data: Record<string, string> = {};
    const dragStart = new Event("dragstart") as DragEvent;
    Object.defineProperty(dragStart, "dataTransfer", {
      value: {
        setData: (type: string, value: string) => (data[type] = value),
        setDragImage: jest.fn(),
      },
    });
    element.dispatchEvent(dragStart);
    expect(JSON.parse(data[KEY_IMAGE_DRAG_MIME])).toEqual({
      instanceId: "viewer",
      viewportId: "viewport-1",
    });
    element.dispatchEvent(new Event("dragend"));
    expect(element.draggable).toBe(false);
    release();
  });
});
