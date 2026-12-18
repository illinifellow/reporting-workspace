/**
 * The level labels layer of one viewport: a canvas over the image with the vertebrae and discs near
 * the slice on screen.
 *
 * Attached to a Cornerstone viewport element when Cornerstone enables it and detached when it
 * disables it. The labels are redrawn after every render of the viewport (new slice, window, zoom,
 * pan, resize) from the series' level map: each label within the configured distance of the slice
 * plane, projected to the canvas (`placeLevelLabels`), from the series' own map or else the study's
 * (`labelsOfImage`), less any label that would cover the viewport's corner text (`clearOfText`). Sizes come from `config.yaml` `levels`, inks and font from the look's
 * `--viewerLevel*` tokens. The layer lives beside Cornerstone's own canvas and SVG annotation layer;
 * a key image capture draws the same labels into its frame with `drawLevelLabels`, so the image in
 * the report carries what the reader saw.
 */
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import type { StackViewportLike } from "@/modules/ohifext/cornerstone";
import { readImageFacts } from "@/modules/ohifext/cornerstone";
import {
  clearOfText,
  labelsOfImage,
  placeLevelLabels,
  type CanvasBox,
  type LevelMap,
} from "@/modules/ohifext/levelmap";
import styles from "@/modules/ohifext/overlay.module.scss";

/** Cornerstone's event after a viewport drew. */
const IMAGE_RENDERED = "CORNERSTONE_IMAGE_RENDERED";

/** What an attached layer reads on every draw. */
export interface OverlaySource {
  /** Level maps by SeriesInstanceUID. */
  levelMaps: () => Readonly<Record<string, LevelMap>>;
  /** Whether the labels show. */
  visible: () => boolean;
}

/** An attached layer. */
export interface LevelOverlay {
  /** Draws the labels again (the maps or the switch changed). */
  redraw: () => void;
  /** Removes the layer and its listener. */
  detach: () => void;
}

/**
 * Reads one of the look's tokens on the viewport.
 *
 * @param element - The viewport element.
 * @param name - Custom property name.
 * @returns Its value.
 * @throws {Error} When the look does not define it.
 */
const readToken = (element: HTMLElement, name: string) => {
  const value = getComputedStyle(element).getPropertyValue(name).trim();
  if (!value)
    throw new Error(
      `Level labels need the look's ${name} token; it is not defined on the viewport`,
    );
  return value;
};

/** The viewer's corner text blocks, siblings of the viewport element in its wrapper. */
const CORNER_TEXT = '[data-cy^="viewport-overlay-"]';

/**
 * Boxes of the corner text drawn over a viewport, relative to the viewport element: one per line of
 * text, measured on the text itself, so a corner block's empty reach (it spans a quarter of the
 * viewport) hides no label.
 *
 * @param element - The viewport element.
 * @returns One box per drawn line of corner text; none when the wrapper has no overlay.
 */
const cornerTextBoxes = (element: HTMLElement): CanvasBox[] => {
  const origin = element.getBoundingClientRect();
  const range = document.createRange();
  return [...(element.parentElement?.querySelectorAll(CORNER_TEXT) ?? [])]
    .flatMap((block) => {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      const rects: DOMRect[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim()) continue;
        range.selectNodeContents(node);
        rects.push(...range.getClientRects());
      }
      return rects;
    })
    .filter((rect) => rect.width > 0 && rect.height > 0)
    .map((rect) => ({
      left: rect.left - origin.left,
      top: rect.top - origin.top,
      right: rect.right - origin.left,
      bottom: rect.bottom - origin.top,
    }));
};

/**
 * Draws the labels of a viewport's current slice into a 2D context laid out in the viewport's CSS
 * pixels: the on-screen layer and a key image capture both draw through it.
 *
 * @param context - The target, its transform already mapping the viewport's CSS pixels.
 * @param viewport - The viewport whose slice and camera place the labels.
 * @param source - Maps and switch; nothing is drawn while the switch is off.
 * @param look - The element that carries the look's `--viewerLevel*` tokens (the viewport on
 *   screen; a hidden capture viewport outside the viewer has none).
 * @param avoid - Boxes no label may cover (the corner text); empty draws every placed label.
 * @throws {Error} When the look lacks a `--viewerLevel*` token and a label is to be drawn.
 */
export const drawLevelLabels = (
  context: CanvasRenderingContext2D,
  viewport: StackViewportLike,
  source: OverlaySource,
  look: HTMLElement,
  avoid: CanvasBox[],
) => {
  const imageId = viewport.getCurrentImageId?.();
  if (!source.visible() || !imageId) return;
  const facts = readImageFacts(imageId);
  const { levels } = OHIFEXT_CONFIG;
  const labels = labelsOfImage(
    source.levelMaps(),
    facts.seriesInstanceUid,
    facts.studyInstanceUid,
    levels.sliceCentreLineToleranceMm,
  );
  const camera = viewport.getCamera();
  if (!labels.length || !camera.focalPoint || !camera.viewPlaneNormal) return;
  const placed = placeLevelLabels({
    labels,
    planePoint: camera.focalPoint,
    normal: camera.viewPlaneNormal,
    toCanvas: (point) => viewport.worldToCanvas(point),
    maxDistanceMm: levels.maxPlaneDistanceMm,
    mergeDistancePx: levels.mergeDistancePx,
  });
  const ink = {
    level: readToken(look, "--viewerLevelDiscInk"),
    vertebra: readToken(look, "--viewerLevelVertebraInk"),
  };
  context.font = `${levels.fontWeight} ${levels.fontSizePx}px ${readToken(look, "--viewerLevelFont")}`;
  context.textBaseline = "middle";
  context.lineJoin = "round";
  context.lineWidth = levels.haloWidthPx;
  context.strokeStyle = readToken(look, "--viewerLevelHalo");
  const halfLine = levels.fontSizePx / 2;
  const shown = clearOfText(
    placed,
    (label) => ({
      left: label.x - levels.markerRadiusPx,
      top: label.y - halfLine,
      right:
        label.x + levels.labelOffsetPx + context.measureText(label.label).width,
      bottom: label.y + halfLine,
    }),
    avoid,
  );
  for (const label of shown) {
    context.fillStyle = ink[label.kind];
    context.beginPath();
    context.arc(label.x, label.y, levels.markerRadiusPx, 0, Math.PI * 2);
    context.fill();
    const textX = label.x + levels.labelOffsetPx;
    context.strokeText(label.label, textX, label.y);
    context.fillText(label.label, textX, label.y);
  }
};

/**
 * Redraws the on-screen layer: sizes it to the viewport at the device pixel ratio, clears it and
 * draws the labels clear of the corner text.
 *
 * @param canvas - The labels canvas.
 * @param viewport - The Cornerstone viewport.
 * @param source - Maps and switch.
 */
const drawLabels = (
  canvas: HTMLCanvasElement,
  viewport: StackViewportLike,
  source: OverlaySource,
) => {
  const ratio = window.devicePixelRatio || 1;
  const { element } = viewport;
  const width = element.clientWidth;
  const height = element.clientHeight;
  if (canvas.width !== Math.round(width * ratio))
    canvas.width = Math.round(width * ratio);
  if (canvas.height !== Math.round(height * ratio))
    canvas.height = Math.round(height * ratio);
  const context = canvas.getContext("2d");
  if (!context) return;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  drawLevelLabels(context, viewport, source, element, cornerTextBoxes(element));
};

/**
 * Attaches the layer to a viewport.
 *
 * @param viewport - The Cornerstone viewport just enabled.
 * @param source - Maps and switch.
 * @returns The layer.
 */
export const attachLevelOverlay = (
  viewport: StackViewportLike,
  source: OverlaySource,
): LevelOverlay => {
  const { element } = viewport;
  const canvas = document.createElement("canvas");
  canvas.className = styles.labels;
  canvas.setAttribute("aria-hidden", "true");
  element.appendChild(canvas);
  const redraw = () => drawLabels(canvas, viewport, source);
  element.addEventListener(IMAGE_RENDERED, redraw);
  redraw();
  return {
    redraw,
    detach: () => {
      element.removeEventListener(IMAGE_RENDERED, redraw);
      canvas.remove();
    },
  };
};
