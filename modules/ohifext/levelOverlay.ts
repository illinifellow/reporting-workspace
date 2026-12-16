/**
 * The per-viewport layer of the workspace extension: a canvas with the level labels of the slice
 * on screen, and the handle a frame is dragged into the report by.
 *
 * Attached to a Cornerstone viewport element when Cornerstone enables it and detached when it
 * disables it. The labels are redrawn after every render of the viewport (new slice, window,
 * zoom, pan, resize) from the series' level map: each label within the configured distance of the
 * slice plane, projected to the canvas (`placeLevelLabels`), from the series' own map or else the
 * study's (`labelsForImage`). The layer lives beside Cornerstone's
 * own canvas and SVG annotation layer, so a captured frame (rendered from those) never holds it.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LuGripVertical } from "react-icons/lu";
import { KEY_IMAGE_DRAG_MIME } from "@/modules/keyimage/types";
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import type { StackViewportLike } from "@/modules/ohifext/cornerstone";
import { readImageFacts } from "@/modules/ohifext/cornerstone";
import {
  labelsForImage,
  placeLevelLabels,
  type LevelMap,
} from "@/modules/ohifext/levels";
import styles from "@/modules/ohifext/overlay.module.scss";

/** Cornerstone's event after a viewport drew. */
const IMAGE_RENDERED = "CORNERSTONE_IMAGE_RENDERED";

/** What an attached layer reads on every draw. */
export interface OverlaySource {
  /** Level maps by SeriesInstanceUID. */
  levelMaps: () => Readonly<Record<string, LevelMap>>;
  /** Whether the labels show. */
  visible: () => boolean;
  /** The viewer instance the viewport belongs to (the drag payload names it). */
  instanceId: string;
  /** Title of the drag handle. */
  handleTitle: string;
}

/** An attached layer. */
export interface LevelOverlay {
  /** Draws the labels again (the maps or the switch changed). */
  redraw: () => void;
  /** Removes the layer and its listeners. */
  detach: () => void;
}

/** Glyph of the drag handle, rendered once. */
const HANDLE_GLYPH = renderToStaticMarkup(createElement(LuGripVertical));

/**
 * Draws the labels of the viewport's current slice.
 *
 * @param canvas - The labels canvas, sized to the viewport.
 * @param viewport - The Cornerstone viewport.
 * @param source - Maps and switch.
 */
const drawLabels = (
  canvas: HTMLCanvasElement,
  viewport: StackViewportLike,
  source: OverlaySource,
) => {
  const ratio = window.devicePixelRatio || 1;
  const width = viewport.element.clientWidth;
  const height = viewport.element.clientHeight;
  if (canvas.width !== Math.round(width * ratio))
    canvas.width = Math.round(width * ratio);
  if (canvas.height !== Math.round(height * ratio))
    canvas.height = Math.round(height * ratio);
  const context = canvas.getContext("2d");
  if (!context) return;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  const imageId = viewport.getCurrentImageId?.();
  if (!source.visible() || !imageId) return;
  const facts = readImageFacts(imageId);
  const labels = labelsForImage(
    source.levelMaps(),
    facts.seriesInstanceUid,
    facts.studyInstanceUid,
  );
  const camera = viewport.getCamera();
  if (!labels.length || !camera.focalPoint || !camera.viewPlaneNormal) return;
  const { levels } = OHIFEXT_CONFIG;
  const placed = placeLevelLabels({
    labels,
    planePoint: camera.focalPoint,
    normal: camera.viewPlaneNormal,
    toCanvas: (point) => viewport.worldToCanvas(point),
    maxDistanceMm: levels.maxPlaneDistanceMm,
    mergeDistancePx: levels.mergeDistancePx,
  });
  context.font = `600 ${levels.fontSizePx}px ${getComputedStyle(document.documentElement).getPropertyValue("--textFont") || "sans-serif"}`;
  context.textBaseline = "middle";
  context.lineJoin = "round";
  for (const label of placed) {
    context.fillStyle = label.kind === "level" ? "#ffd479" : "#ffffff";
    context.beginPath();
    context.arc(label.x, label.y, levels.markerRadiusPx, 0, Math.PI * 2);
    context.fill();
    const textX = label.x + levels.labelOffsetPx;
    context.lineWidth = 3;
    context.strokeStyle = "rgba(0, 0, 0, 0.75)";
    context.strokeText(label.label, textX, label.y);
    context.fillText(label.label, textX, label.y);
  }
};

/**
 * Attaches the layer to a viewport.
 *
 * @param viewport - The Cornerstone viewport just enabled.
 * @param source - Maps, switch and the instance id.
 * @returns The layer.
 */
export const attachLevelOverlay = (
  viewport: StackViewportLike,
  source: OverlaySource,
): LevelOverlay => {
  const { element } = viewport;
  const layer = document.createElement("div");
  layer.className = styles.overlay;
  layer.dataset.ohifext = "overlay";
  const canvas = document.createElement("canvas");
  canvas.className = styles.labels;
  canvas.setAttribute("aria-hidden", "true");
  const handle = document.createElement("div");
  handle.className = styles.handle;
  handle.draggable = true;
  handle.tabIndex = 0;
  handle.title = source.handleTitle;
  handle.setAttribute("role", "button");
  handle.setAttribute("aria-label", source.handleTitle);
  handle.innerHTML = HANDLE_GLYPH;
  layer.append(canvas, handle);
  element.appendChild(layer);
  let preview: HTMLCanvasElement | null = null;
  const onDragStart = (event: DragEvent) => {
    if (!event.dataTransfer) return;
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData(
      KEY_IMAGE_DRAG_MIME,
      JSON.stringify({
        instanceId: source.instanceId,
        viewportId: viewport.id,
      }),
    );
    const shown = viewport.getCanvas();
    const scale = Math.min(1, 160 / Math.max(1, shown.width));
    preview = document.createElement("canvas");
    preview.width = Math.max(1, Math.round(shown.width * scale));
    preview.height = Math.max(1, Math.round(shown.height * scale));
    preview
      .getContext("2d")
      ?.drawImage(shown, 0, 0, preview.width, preview.height);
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
  const onDragEnd = () => {
    preview?.remove();
    preview = null;
  };
  handle.addEventListener("dragstart", onDragStart);
  handle.addEventListener("dragend", onDragEnd);
  // Cornerstone's tools listen for presses on the viewport; a press on the handle is a drag.
  const stopPress = (event: Event) => event.stopPropagation();
  handle.addEventListener("mousedown", stopPress);
  handle.addEventListener("pointerdown", stopPress);
  const redraw = () => drawLabels(canvas, viewport, source);
  element.addEventListener(IMAGE_RENDERED, redraw);
  redraw();
  return {
    redraw,
    detach: () => {
      element.removeEventListener(IMAGE_RENDERED, redraw);
      handle.removeEventListener("dragstart", onDragStart);
      handle.removeEventListener("dragend", onDragEnd);
      handle.removeEventListener("mousedown", stopPress);
      handle.removeEventListener("pointerdown", stopPress);
      onDragEnd();
      layer.remove();
    },
  };
};
