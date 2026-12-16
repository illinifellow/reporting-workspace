/**
 * Host detection. Breaks if the desktop shell's own answer is ignored in favour of the browser's.
 */
import { isMacHost } from "@/modules/platform";

afterEach(() => {
  delete window.workspaceDesktop;
});

describe("isMacHost", () => {
  it("follows the desktop shell's platform", () => {
    window.workspaceDesktop = {
      isDesktop: true,
      platform: "win32",
      shellVersion: null,
      electronVersion: "34",
      setMenuCommands: () => undefined,
      onMenuCommand: () => () => undefined,
    };
    expect(isMacHost()).toBe(false);
    window.workspaceDesktop.platform = "darwin";
    expect(isMacHost()).toBe(true);
  });

  it("asks the browser outside the shell", () => {
    const platform = jest
      .spyOn(window.navigator, "platform", "get")
      .mockReturnValue("MacIntel");
    expect(isMacHost()).toBe(true);
    platform.mockReturnValue("Win32");
    expect(isMacHost()).toBe(false);
  });
});
