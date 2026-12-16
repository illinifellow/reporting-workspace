/**
 * Meta of a captured key image: what the caption and the `key_images` row are built from. Breaks
 * if the image number is 0-based, the window is read wrong from the VOI range, a prior is not
 * marked, an axial image loses its level, or a sagittal one gets a level instead of a side.
 */
import {
  buildCaptureMeta,
  type CaptureMetaInput,
} from "@/modules/ohifext/captureMeta";

const AXIAL: CaptureMetaInput = {
  studyUid: "1.2",
  seriesUid: "1.2.3",
  sopUid: "1.2.3.4",
  frame: 1,
  imageIndex: 13,
  imageCount: 28,
  seriesDescription: "Ax T2",
  studyDate: "20240312",
  orientation: [1, 0, 0, 0, 1, 0],
  position: [-100, -100, 26],
  stackEnds: [
    [-100, -100, 0],
    [-100, -100, 60],
  ],
  voiRange: { lower: 300, upper: 1540 },
  zoom: 1.4,
  priorStudyUids: ["1.2"],
  levelLabels: [
    { label: "L4-L5", kind: "level", position: [0, 0, 25] },
    { label: "L5-S1", kind: "level", position: [0, 0, -5] },
  ],
};

describe("buildCaptureMeta", () => {
  it("describes an axial prior image with its level", () => {
    expect(buildCaptureMeta(AXIAL)).toEqual({
      studyUid: "1.2",
      seriesUid: "1.2.3",
      sopUid: "1.2.3.4",
      frame: 1,
      imageIndex: 14,
      imageCount: 28,
      plane: "axial",
      seriesDescription: "Ax T2",
      studyDate: "20240312",
      isPrior: true,
      windowCenter: 920,
      windowWidth: 1240,
      zoom: 1.4,
      level: "L4-L5",
    });
  });

  it("gives a sagittal image its side and no level", () => {
    const meta = buildCaptureMeta({
      ...AXIAL,
      priorStudyUids: [],
      orientation: [0, 1, 0, 0, 0, -1],
      position: [-14, -100, 100],
      stackEnds: [
        [-30, -100, 100],
        [30, -100, 100],
      ],
    });
    expect(meta).toMatchObject({
      plane: "sagittal",
      side: "right",
      isPrior: false,
    });
    expect(meta.level).toBeUndefined();
  });

  it("leaves level and side out when the geometry is unknown", () => {
    const meta = buildCaptureMeta({
      ...AXIAL,
      orientation: undefined,
      position: undefined,
      voiRange: undefined,
    });
    expect(meta).toMatchObject({
      plane: "oblique",
      windowCenter: 0,
      windowWidth: 0,
    });
    expect(meta).not.toHaveProperty("level");
    expect(meta).not.toHaveProperty("side");
  });
});
