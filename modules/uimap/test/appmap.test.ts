/**
 * The application map voice plans against for places not on screen. Breaks when a settings row,
 * a pane or an avatar menu row stops being reachable by voice, or when a switch loses the direct
 * command that sets it.
 */
import { buildAppMap } from "@/modules/uimap/appmap";
import { SETTINGS_CONFIG } from "@/modules/settings/config";
import { PANE_IDS } from "@/modules/workstation/panes";

describe("app map", () => {
  const map = buildAppMap();

  /** A switch off screen is set directly, with its path for the planner to say where it lives. */
  it("names every settings switch with its path and the command that sets it", () => {
    expect(map).toContain(
      'Settings › Display › Bionic reading (switch) = settings.set {"preference":"display.bionicReading"}',
    );
    const preferences = SETTINGS_CONFIG.sections.flatMap((section) =>
      section.blocks.flatMap((block) =>
        "rows" in block
          ? block.rows.flatMap((row) =>
              (row.kind === "toggle" || row.kind === "choice") && row.preference
                ? [row.preference]
                : [],
            )
          : [],
      ),
    );
    for (const preference of preferences)
      expect(map.some((entry) => entry.includes(`"${preference}"`))).toBe(true);
  });

  /** A control without its own command is reached by opening its section, then pressing it. */
  it("leads to on-screen controls through the section that shows them", () => {
    expect(
      map.some((entry) =>
        /^Settings › Voice › .+ = settings\.voice, then press it on screen$/.test(
          entry,
        ),
      ),
    ).toBe(true);
    for (const section of SETTINGS_CONFIG.sections)
      expect(
        map.some((entry) => entry.endsWith(`= settings.${section.id}`)),
      ).toBe(true);
  });

  /** Every pane and the avatar menu are on the map, so they can be opened from anywhere. */
  it("carries the panes and the avatar menu", () => {
    for (const pane of PANE_IDS)
      expect(map).toContain(`Pane ${pane} = dock.show {"pane":"${pane}"}`);
    expect(map).toContain("Avatar menu › settings = settings.open");
  });

  /** The map travels with every planner request, so it stays small. */
  it("stays within a small budget", () => {
    expect(JSON.stringify(map).length).toBeLessThan(12000);
  });
});
