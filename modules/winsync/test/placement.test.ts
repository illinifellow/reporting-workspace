/**
 * Where a pane's own window opens. Breaks if a remembered window lands off every screen (a screen
 * unplugged since), if a moved window does not open where the reader left it next time, or if
 * "Reset detached panes" keeps the old places.
 */
import {
  isReachable,
  isWindowBounds,
  windowFeatures,
} from "@/modules/winsync/placement";
import { winsyncActions } from "@/modules/winsync/reducer";
import { workstationActions } from "@/modules/workstation/reducer";
import { createStore } from "@/store/configureStore";

const LEFT_SCREEN = {
  availLeft: 0,
  availTop: 25,
  availWidth: 1920,
  availHeight: 1055,
};
const RIGHT_SCREEN = { ...LEFT_SCREEN, availLeft: 1920 };
const ON_RIGHT = { left: 2100, top: 60, width: 900, height: 700 };

describe("pane window placement", () => {
  it("keeps a box that is on a present screen and drops one left on a screen that is gone", () => {
    expect(isReachable(ON_RIGHT, [LEFT_SCREEN, RIGHT_SCREEN], 48)).toBe(true);
    expect(isReachable(ON_RIGHT, [LEFT_SCREEN], 48)).toBe(false);
    expect(isReachable(ON_RIGHT, null, 48)).toBe(true);
  });

  it("refuses boxes read back broken", () => {
    expect(isWindowBounds(ON_RIGHT)).toBe(true);
    expect(isWindowBounds({ ...ON_RIGHT, width: 0 })).toBe(false);
    expect(isWindowBounds({ left: 1 })).toBe(false);
  });

  it("opens a moved pane where it was, and at the default size after a reset", () => {
    const open = jest
      .spyOn(window, "open")
      .mockReturnValue({
        closed: false,
        focus: jest.fn(),
        close: jest.fn(),
      } as unknown as Window);
    const store = createStore();
    store.dispatch(winsyncActions.START({ kind: "main" }));
    store.dispatch(
      winsyncActions.SCREENS_READ({
        permission: "granted",
        screens: [LEFT_SCREEN, RIGHT_SCREEN],
      }),
    );
    store.dispatch(
      winsyncActions.PLACEMENT_CHANGED({ pane: "report", bounds: ON_RIGHT }),
    );
    store.dispatch(workstationActions.POP_OUT("report"));
    expect(open).toHaveBeenLastCalledWith(
      "/pane/report",
      expect.any(String),
      windowFeatures(ON_RIGHT, { width: 1, height: 1 }),
    );
    store.dispatch(winsyncActions.FORGET_PLACEMENTS());
    store.dispatch(workstationActions.RETURN_PANE("report"));
    store.dispatch(workstationActions.POP_OUT("report"));
    expect(open.mock.calls.at(-1)?.[2]).not.toContain("left=");
    open.mockRestore();
  });
});
