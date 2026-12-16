/**
 * Seam snapping: a dragged seam pulled onto the nearest set position within reach. Breaks if a
 * seam snaps from too far, picks a farther target, or snaps to the split's own ends.
 */
import { snapSeam } from "@/modules/dock/dockSplit";

describe("snapSeam", () => {
  it("snaps to the nearest target within reach", () => {
    expect(snapSeam(497, 1000, [0.25, 0.5], 8)).toBe(500);
    expect(snapSeam(254, 1000, [0.25, 0.26], 8)).toBe(250);
  });

  it("leaves a seam beyond reach where it is", () => {
    expect(snapSeam(480, 1000, [0.5], 8)).toBeNull();
    expect(snapSeam(500, 1000, [0.5], 0)).toBeNull();
  });

  it("ignores targets at or past the split's ends", () => {
    expect(snapSeam(2, 1000, [0, 1], 8)).toBeNull();
  });
});
