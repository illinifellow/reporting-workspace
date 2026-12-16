/**
 * Reaching a popped pane's own window from the main window. Breaks if a reload of the main window
 * loses the way back to a pane window that is still open, if a gone window is answered with a new
 * blank one, or if a window the channel never heard from is opened by name.
 */
import { paneWindowName, reachPaneWindow } from "@/modules/winsync/sagas";

const fakeWindow = (href: string) =>
  ({
    closed: false,
    focus: jest.fn(),
    close: jest.fn(),
    location: { href },
  }) as unknown as Window;

describe("reaching a pane window", () => {
  afterEach(() => jest.restoreAllMocks());

  it("finds a live pane window again by its name after the handle was lost", () => {
    const paneWindow = fakeWindow("https://localhost/pane/viewer");
    const open = jest.spyOn(window, "open").mockReturnValue(paneWindow);
    expect(reachPaneWindow("viewer", true)).toBe(paneWindow);
    expect(open).toHaveBeenCalledWith("", paneWindowName("viewer"));
  });

  it("closes the blank window a gone pane window's name opens and answers none", () => {
    const blank = fakeWindow("about:blank");
    jest.spyOn(window, "open").mockReturnValue(blank);
    expect(reachPaneWindow("report", true)).toBeNull();
    expect(blank.close).toHaveBeenCalled();
  });

  it("opens nothing for a pane whose window never answered", () => {
    const open = jest.spyOn(window, "open");
    expect(reachPaneWindow("worklist", false)).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });
});
