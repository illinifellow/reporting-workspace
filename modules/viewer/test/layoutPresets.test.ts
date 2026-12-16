/**
 * The layout menu's presets while an embedded viewer switches studies (an embedding edit of the
 * vendored Cornerstone extension). Breaks if a grid that still names a display set the service no
 * longer holds throws "Cannot read properties of undefined (reading 'Modality')" from the toolbar.
 */
// Loaded at run time: the vendored OHIF sources are not type-checked with the app.
const { default: layoutSelectorCustomization } = jest.requireActual<{
  default: Record<string, unknown>;
}>(
  "@/modules/viewer/ohif/extensions/cornerstone/src/customizations/layoutSelectorCustomization",
);

const PRESET = { id: "mpr", name: "MPR", icon: "layout", isPreset: true };

const servicesWith = (displaySets: Record<string, object>) => ({
  services: {
    hangingProtocolService: {
      protocols: new Map([[PRESET.id, PRESET]]),
      areRequiredSelectorsValid: () => true,
    },
    viewportGridService: {
      getActiveViewportId: () => "viewport-1",
      getDisplaySetsUIDsForViewport: () => ["gone", "kept"],
    },
    displaySetService: {
      getDisplaySetByUID: (uid: string) => displaySets[uid],
    },
  },
});

describe("layoutSelector.advancedPresetGenerator", () => {
  it("skips display sets the service no longer holds instead of throwing", () => {
    const generate = layoutSelectorCustomization[
      "layoutSelector.advancedPresetGenerator"
    ] as (options: { servicesManager: unknown }) => unknown[];
    const servicesManager = servicesWith({
      kept: { displaySetInstanceUID: "kept", Modality: "MR" },
    });
    expect(generate({ servicesManager })).toEqual([
      {
        icon: "layout",
        title: "MPR",
        commandOptions: { protocolId: "mpr" },
        disabled: false,
      },
    ]);
  });
});
