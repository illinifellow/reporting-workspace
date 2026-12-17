/**
 * Two tabs of the workspace on one case, each with its own window family. Breaks if a tab opening a
 * case reaches another tab (the earlier tab reloads its report, its editor unmounts and the edit
 * lock passes to the newer tab), or if a pane window stops following the tab that popped it out.
 */
import type { Store } from "@reduxjs/toolkit";

/** One window: its own copy of the modules, so each has its own family token and store. */
interface TestWindow {
  store: Store;
  token: string;
  openCase: (id: string) => void;
  openId: () => string | null;
}

/**
 * Loads a window's modules in isolation and starts its window family role.
 *
 * @param role - Main window (a tab) or a pane window.
 * @param opener - The window that popped this one out; `null` for a tab.
 * @returns The window.
 */
const startWindow = (
  role: { kind: "main" } | { kind: "pane"; pane: "report" },
  opener: TestWindow | null,
): TestWindow => {
  let made: TestWindow | null = null;
  Object.defineProperty(window, "opener", {
    configurable: true,
    value: opener ? { sessionStorage: { getItem: () => opener.token } } : null,
  });
  jest.isolateModules(() => {
    const { createStore } = jest.requireActual("@/store/configureStore");
    const { caseActions } = jest.requireActual("@/modules/case/reducer");
    const { winsyncActions } = jest.requireActual("@/modules/winsync/reducer");
    const { windowFamilyToken } = jest.requireActual(
      "@/modules/winsync/family",
    );
    const store: Store = createStore();
    const token: string = windowFamilyToken();
    store.dispatch(winsyncActions.START(role));
    made = {
      store,
      token,
      openCase: (id) => store.dispatch(caseActions.OPENED({ id })),
      openId: () => store.getState().case.data.openId,
    };
  });
  return made as unknown as TestWindow;
};

/** Lets the channel's queued deliveries and the sagas they start run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("window families", () => {
  beforeEach(() => sessionStorage.clear());

  it("keeps a second tab on the same case from touching the first tab", async () => {
    const firstTab = startWindow({ kind: "main" }, null);
    firstTab.openCase("case-a");
    await settle();
    const firstOpenedAt = firstTab.store.getState().case.data.openedAt;
    const secondTab = startWindow({ kind: "main" }, null);
    expect(secondTab.token).not.toBe(firstTab.token);
    secondTab.openCase("case-a");
    await settle();
    // The first tab did not open the case again, so its report and editor stay as they are.
    expect(firstTab.store.getState().case.data.openedAt).toBe(firstOpenedAt);
    secondTab.openCase("case-b");
    await settle();
    expect(firstTab.openId()).toBe("case-a");
  });

  it("keeps a pane window following the tab that popped it out", async () => {
    const tab = startWindow({ kind: "main" }, null);
    const pane = startWindow({ kind: "pane", pane: "report" }, tab);
    expect(pane.token).toBe(tab.token);
    const otherTab = startWindow({ kind: "main" }, null);
    tab.openCase("case-a");
    await settle();
    expect(pane.openId()).toBe("case-a");
    otherTab.openCase("case-b");
    await settle();
    expect(pane.openId()).toBe("case-a");
    expect(tab.openId()).toBe("case-a");
  });
});
