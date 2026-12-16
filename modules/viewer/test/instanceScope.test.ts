/**
 * Per-instance ids of OHIF's page-wide Cornerstone registries (an embedding edit of the vendored
 * Cornerstone extension). Breaks if two viewers on one page got the same rendering engine or tool
 * group ids, or if one viewer's teardown could destroy another viewer's tool groups.
 */
import {
  getRenderingEngineId,
  ownsId,
  scopeId,
  unscopeId,
} from "@/modules/viewer/ohif/extensions/cornerstone/src/utils/instanceScope";

jest.mock("@cornerstonejs/tools", () => ({
  ToolGroupManager: {},
  SynchronizerManager: {},
}));

const left = { instanceId: "left" };
const right = { instanceId: "right" };

describe("instance scope", () => {
  it("gives each viewer its own rendering engine id", () => {
    expect(getRenderingEngineId(left)).not.toBe(getRenderingEngineId(right));
  });

  it("scopes idempotently and round-trips the plain id", () => {
    const scoped = scopeId(left, "default");
    expect(scopeId(left, scoped)).toBe(scoped);
    expect(unscopeId(left, scoped)).toBe("default");
    expect(ownsId(left, scoped)).toBe(true);
    expect(ownsId(right, scoped)).toBe(false);
  });

  it("falls back to one shared id when no instance id is set", () => {
    expect(scopeId({}, "default")).toBe("ohif::default");
  });
});
