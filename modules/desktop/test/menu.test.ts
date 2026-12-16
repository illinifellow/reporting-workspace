/**
 * The desktop shell's native menu list. Breaks if the menu offers a command the palette hides or one
 * that needs arguments, files a command under the wrong menu, shows a command as runnable while it is
 * refused, or gives the shell an accelerator Electron would not read.
 */
import { COMMANDS } from "@/modules/command/catalog";
import { selectCommandContext } from "@/modules/command/selectors";
import { DESKTOP_CONFIG } from "@/modules/desktop/config";
import { acceleratorOf, buildMenuDescriptors } from "@/modules/desktop/menu";
import { selectKeymap } from "@/modules/shortcuts/selectors";
import { createStore } from "@/store/configureStore";

describe("acceleratorOf", () => {
  it.each([
    ["Mod+Shift+KeyK", "CmdOrCtrl+Shift+K"],
    ["Alt+Digit1", "Alt+1"],
    ["Mod+ArrowDown", "CmdOrCtrl+Down"],
    ["Ctrl+Slash", "Control+/"],
  ])("turns %s into %s", (chord, accelerator) =>
    expect(acceleratorOf(chord)).toBe(accelerator),
  );
});

describe("buildMenuDescriptors", () => {
  const state = createStore().getState();
  const descriptors = buildMenuDescriptors(
    COMMANDS,
    selectCommandContext(state),
    selectKeymap(state),
    {},
  );
  const menuOfArea = new Map(
    Object.entries(DESKTOP_CONFIG.menus).flatMap(([menu, areas]) =>
      areas.map((area) => [area, menu]),
    ),
  );

  it("lists only palette commands that run without arguments, each under its area's menu", () => {
    expect(descriptors.length).toBeGreaterThan(0);
    descriptors.forEach((descriptor) => {
      const command = COMMANDS.find(({ id }) => id === descriptor.id)!;
      expect(command.palette).not.toBe(false);
      expect(!command.args || command.args.safeParse(undefined).success).toBe(
        true,
      );
      expect(descriptor.menu).toBe(menuOfArea.get(command.area));
    });
    expect(descriptors.some(({ id }) => id === "viewer.goToSlice")).toBe(false);
  });

  it("marks a command refused now as disabled", () =>
    expect(
      descriptors.find(({ id }) => id === "dock.focus.viewer")?.isEnabled,
    ).toBe(false));
});
