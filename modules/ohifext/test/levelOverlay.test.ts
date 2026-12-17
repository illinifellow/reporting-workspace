/**
 * The level labels drawn into a 2D context, the path a key image capture takes. Breaks if a key
 * image stops carrying the labels the viewport shows, draws them while the reader switched them off,
 * or loses the look's inks.
 */
import type { StackViewportLike } from "@/modules/ohifext/cornerstone";
import { drawLevelLabels } from "@/modules/ohifext/levelOverlay";
import type { LevelMap } from "@/modules/ohifext/levelmap";

jest.mock("@cornerstonejs/core", () => ({
  metaData: {
    get: (module: string) =>
      module === "generalSeriesModule"
        ? { seriesInstanceUID: "series-1" }
        : module === "generalStudyModule"
          ? { studyInstanceUID: "study-1" }
          : undefined,
  },
}));

const MAPS: Record<string, LevelMap> = {
  "series-1": {
    studyInstanceUid: "study-1",
    seriesInstanceUid: "series-1",
    labels: [
      { label: "C3", kind: "vertebra", position: [0, 0, 0] },
      { label: "C3-C4", kind: "level", position: [0, 40, 0] },
    ],
  },
};

const setup = (visible: boolean) => {
  const look = document.createElement("div");
  look.style.setProperty("--viewerLevelDiscInk", "rgb(255, 200, 90)");
  look.style.setProperty("--viewerLevelVertebraInk", "rgb(255, 255, 255)");
  look.style.setProperty("--viewerLevelFont", "sans-serif");
  look.style.setProperty("--viewerLevelHalo", "rgb(0, 0, 0)");
  document.body.appendChild(look);
  const viewport = {
    element: document.createElement("div"),
    getCurrentImageId: () => "image-1",
    getCamera: () => ({ focalPoint: [0, 0, 0], viewPlaneNormal: [1, 0, 0] }),
    worldToCanvas: ([, y, z]: number[]) => [100 + z, 50 + y],
  } as unknown as StackViewportLike;
  const fills: { text: string; ink: string }[] = [];
  const context = {
    fillStyle: "",
    measureText: (text: string) => ({ width: text.length * 7 }),
    beginPath: jest.fn(),
    arc: jest.fn(),
    fill: jest.fn(),
    strokeText: jest.fn(),
    fillText(this: { fillStyle: unknown }, text: string) {
      fills.push({ text, ink: String(this.fillStyle) });
    },
  } as unknown as CanvasRenderingContext2D;
  drawLevelLabels(
    context,
    viewport,
    { levelMaps: () => MAPS, visible: () => visible },
    look,
    [],
  );
  return fills;
};

describe("drawLevelLabels", () => {
  it("draws every label of the slice in its kind's ink from the look", () => {
    expect(setup(true)).toEqual([
      { text: "C3", ink: "rgb(255, 255, 255)" },
      { text: "C3-C4", ink: "rgb(255, 200, 90)" },
    ]);
  });

  it("draws nothing while the labels are switched off", () => {
    expect(setup(false)).toEqual([]);
  });
});
