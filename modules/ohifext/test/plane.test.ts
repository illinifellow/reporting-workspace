/**
 * Key image plane geometry: the plane of an image and the side of a sagittal one. Breaks if a
 * sagittal slice is called axial, or left and right swap (LPS: +x is the patient's left).
 */
import { planeOf, sideOf } from "@/modules/ohifext/plane";

const SAGITTAL = [0, 1, 0, 0, 0, -1];
const AXIAL = [1, 0, 0, 0, 1, 0];

describe("planeOf", () => {
  it("names the plane by the image normal", () => {
    expect(planeOf(SAGITTAL)).toBe("sagittal");
    expect(planeOf(AXIAL)).toBe("axial");
    expect(planeOf([1, 0, 0, 0, 0, -1])).toBe("coronal");
    expect(planeOf([1, 0, 0, 0, 0.7, 0.7])).toBe("oblique");
    expect(planeOf(undefined)).toBe("oblique");
  });
});

describe("sideOf", () => {
  it("reads +x as the patient's left and a band around the middle as midline", () => {
    expect(sideOf(12, 0, 4)).toBe("left");
    expect(sideOf(-12, 0, 4)).toBe("right");
    expect(sideOf(3, 0, 4)).toBe("midline");
  });
});
