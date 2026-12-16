/**
 * Series order: a plane and weighting pair stands in the order once. Breaks if the editor's add
 * slot offers a pair already listed, if a row may pick another row's pair, or if a stored order
 * with a repeated pair loads (its rows would share one key and the list would misdraw).
 */
import { SETTINGS_CONFIG } from "@/modules/settings/config";
import { mergePreferences } from "@/modules/settings/sagas";
import {
  firstFreePair,
  hasDistinctPairs,
  pairsHeldElsewhere,
  seriesPairKey,
} from "@/modules/settings/seriesOrder";

const PLANES = ["sagittal", "axial"];
const WEIGHTINGS = ["T1", "T2"];

describe("series order", () => {
  it("adds the first pair the order lacks, and nothing once all are listed", () => {
    const order = [
      { plane: "sagittal", weighting: "T1" },
      { plane: "sagittal", weighting: "T2" },
    ];
    expect(firstFreePair(order, PLANES, WEIGHTINGS)).toEqual({
      plane: "axial",
      weighting: "T1",
    });
    const full = [
      ...order,
      { plane: "axial", weighting: "T1" },
      { plane: "axial", weighting: "T2" },
    ];
    expect(firstFreePair(full, PLANES, WEIGHTINGS)).toBeNull();
  });

  it("keeps a row's own pair free to it and every other row's pair held", () => {
    const order = [
      { plane: "axial", weighting: "T2" },
      { plane: "sagittal", weighting: "T1" },
    ];
    const held = pairsHeldElsewhere(order, 0);
    expect(held.has(seriesPairKey(order[0]))).toBe(false);
    expect(held.has(seriesPairKey(order[1]))).toBe(true);
  });

  it("drops a stored order with a repeated pair back to the default", () => {
    const repeated = [
      { plane: "axial", weighting: "T2" },
      { plane: "axial", weighting: "T2" },
    ];
    expect(hasDistinctPairs(repeated)).toBe(false);
    expect(
      mergePreferences({ viewer: { seriesOrder: repeated } }).viewer
        .seriesOrder,
    ).toEqual(SETTINGS_CONFIG.defaults.viewer.seriesOrder);
  });
});
