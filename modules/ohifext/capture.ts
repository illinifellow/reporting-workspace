/**
 * Key image capture: a viewport's current image at its natural size, as the reader set it up.
 *
 * WHAT IS CAPTURED: the image with the current window (and inversion, colormap, rotation and
 * flips), the reader's own measurements on that slice and whatever the caller draws over them (the
 * level labels). WHAT IS LEFT OUT: the corner text (patient and acquisition details the report's
 * caption already names), the orientation markers, the cursor and the zoom and pan, since the frame
 * shows the whole slice. A hidden viewport of the image's pixel size is enabled in the same
 * rendering engine, given the same stack, slice and display properties, added to the tool group so
 * the measurements are drawn, rendered once, copied together with its SVG annotation layer into one
 * canvas, decorated, encoded as WebP and removed. The viewport on screen is never touched.
 *
 * OHIF side only: imported by the adapter.
 */
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import type { StackViewportLike } from "@/modules/ohifext/cornerstone";
import { CaptureError } from "@/modules/ohifext/handle";

/** Id of the hidden capture viewport; one capture at a time per rendering engine. */
export const CAPTURE_VIEWPORT_ID = "ohifext-capture";

/** What the annotation renderer dispatches on an element once it drew its layer. */
const ANNOTATION_RENDERED = "CORNERSTONE_TOOLS_ANNOTATION_RENDERED";

/** Cornerstone's event after a viewport drew. */
const IMAGE_RENDERED = "CORNERSTONE_IMAGE_RENDERED";

/** A tool group, so the reader's measurements are drawn in the hidden viewport too. */
export interface CaptureToolGroup {
  addViewport: (viewportId: string, renderingEngineId?: string) => void;
  removeViewports: (renderingEngineId: string, viewportId?: string) => void;
}

/**
 * Draws over a rendered frame, in the hidden viewport's CSS pixels (the context's transform maps
 * them to the frame's pixels).
 */
export type FrameDecorator = (
  context: CanvasRenderingContext2D,
  viewport: StackViewportLike,
) => void;

/** A rendered frame before encoding. */
export interface RenderedFrame {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

/**
 * Resolves on the first `eventName` on `element`, or after `timeoutMs`.
 *
 * @param element - Dispatching element.
 * @param eventName - The event.
 * @param timeoutMs - Longest wait.
 * @returns True when the event came, false on timeout.
 */
const waitFor = (element: HTMLElement, eventName: string, timeoutMs: number) =>
  new Promise<boolean>((resolve) => {
    const settle = (arrived: boolean) => {
      window.clearTimeout(timer);
      element.removeEventListener(eventName, onEvent);
      resolve(arrived);
    };
    const onEvent = () => settle(true);
    const timer = window.setTimeout(() => settle(false), timeoutMs);
    element.addEventListener(eventName, onEvent);
  });

/**
 * Rasterises an SVG layer into an image of the given size.
 *
 * @param svg - The layer.
 * @param width - CSS width the layer is laid out at.
 * @param height - CSS height.
 * @returns The image, loaded.
 * @throws {CaptureError} `RENDER_FAILED` when the browser cannot load the serialised layer.
 */
const rasterise = (svg: SVGSVGElement, width: number, height: number) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const copy = svg.cloneNode(true) as SVGSVGElement;
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    copy.setAttribute("width", String(width));
    copy.setAttribute("height", String(height));
    const url = URL.createObjectURL(
      new Blob([new XMLSerializer().serializeToString(copy)], {
        type: "image/svg+xml",
      }),
    );
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(
        new CaptureError(
          "RENDER_FAILED",
          "The measurement layer could not be drawn",
        ),
      );
    };
    image.src = url;
  });

/**
 * Renders a viewport's current image at its natural size.
 *
 * @param viewport - The viewport on screen; only a stack viewport with an image can be captured.
 * @param toolGroup - Its tool group, for the reader's measurements; `null` draws none.
 * @param decorate - Draws over the image and the measurements with the hidden viewport, whose slice
 *   and camera are the frame's; omitted draws nothing more.
 * @returns A canvas of the image's columns × rows pixels.
 * @throws {CaptureError} `NO_IMAGE` without an image or engine, `RENDER_FAILED` when the hidden
 *   viewport is not drawn in time (also while the page is hidden: browsers run no animation frames
 *   then).
 */
export const renderNaturalFrame = async (
  viewport: StackViewportLike,
  toolGroup: CaptureToolGroup | null,
  decorate?: FrameDecorator,
): Promise<RenderedFrame> => {
  const engine = viewport.getRenderingEngine();
  const imageIds = viewport.getImageIds?.() ?? [];
  const [columns, rows] = viewport.getImageData?.()?.dimensions ?? [];
  if (
    viewport.type !== "stack" ||
    !engine ||
    !imageIds.length ||
    !(columns > 0) ||
    !(rows > 0)
  )
    throw new CaptureError(
      "NO_IMAGE",
      "The viewport shows no stack image to capture",
    );
  if (document.visibilityState === "hidden")
    throw new CaptureError("RENDER_FAILED", "The viewer's window is hidden");
  const ratio = window.devicePixelRatio || 1;
  const element = document.createElement("div");
  element.setAttribute("aria-hidden", "true");
  Object.assign(element.style, {
    position: "fixed",
    left: "-100000px",
    top: "0",
    width: `${columns / ratio}px`,
    height: `${rows / ratio}px`,
    pointerEvents: "none",
  });
  document.body.appendChild(element);
  let enabled = false;
  let grouped = false;
  try {
    engine.enableElement({
      viewportId: CAPTURE_VIEWPORT_ID,
      type: "stack",
      element,
      defaultOptions: { background: [0, 0, 0] },
    });
    enabled = true;
    const copy = engine.getViewport(CAPTURE_VIEWPORT_ID);
    if (!copy?.setStack)
      throw new CaptureError(
        "RENDER_FAILED",
        "The hidden viewport did not enable",
      );
    await copy.setStack(imageIds, viewport.getCurrentImageIdIndex?.() ?? 0);
    const properties = viewport.getProperties?.();
    if (properties) copy.setProperties?.(properties);
    copy.resetCamera?.();
    const presentation = viewport.getViewPresentation?.();
    copy.setViewPresentation?.({
      rotation: presentation?.rotation ?? 0,
      flipHorizontal: presentation?.flipHorizontal ?? false,
      flipVertical: presentation?.flipVertical ?? false,
      zoom: 1,
      pan: [0, 0],
    });
    if (toolGroup) {
      toolGroup.addViewport(CAPTURE_VIEWPORT_ID, engine.id);
      grouped = true;
    }
    const { renderTimeoutMs, annotationTimeoutMs } = OHIFEXT_CONFIG.capture;
    const annotations = grouped
      ? waitFor(element, ANNOTATION_RENDERED, annotationTimeoutMs)
      : Promise.resolve(false);
    const drawn = waitFor(element, IMAGE_RENDERED, renderTimeoutMs);
    copy.render();
    if (!(await drawn))
      throw new CaptureError(
        "RENDER_FAILED",
        "The hidden viewport was not drawn in time",
      );
    await annotations;
    const source = copy.getCanvas();
    const frame = document.createElement("canvas");
    frame.width = columns;
    frame.height = rows;
    const context = frame.getContext("2d");
    if (!context)
      throw new CaptureError("RENDER_FAILED", "No 2D context for the frame");
    context.drawImage(source, 0, 0, columns, rows);
    const svg = element.querySelector<SVGSVGElement>("svg.svg-layer");
    if (svg?.childElementCount) {
      const layer = await rasterise(svg, columns / ratio, rows / ratio);
      context.drawImage(layer, 0, 0, columns, rows);
    }
    if (decorate) {
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      decorate(context, copy);
      context.setTransform(1, 0, 0, 1, 0, 0);
    }
    return { canvas: frame, width: columns, height: rows };
  } finally {
    if (grouped) toolGroup?.removeViewports(engine.id, CAPTURE_VIEWPORT_ID);
    if (enabled) engine.disableElement(CAPTURE_VIEWPORT_ID);
    element.remove();
  }
};

/**
 * Encodes a frame as WebP.
 *
 * @param canvas - The frame.
 * @returns The WebP blob.
 * @throws {CaptureError} `ENCODE_FAILED` when the browser produced nothing or another type.
 */
export const encodeWebp = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob?.type === "image/webp"
          ? resolve(blob)
          : reject(
              new CaptureError(
                "ENCODE_FAILED",
                "The browser did not encode WebP",
              ),
            ),
      "image/webp",
      OHIFEXT_CONFIG.capture.quality,
    ),
  );
