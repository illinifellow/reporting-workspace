/**
 * Compare is a reader preference: a press of a viewer's compare toggle flips the stored setting
 * (twice brings it back), so the next case opens the way the reader left it. Breaks when compare
 * falls back to a per-viewer state that is forgotten between cases.
 */
import { viewerActions } from "@/modules/ohifext/reducer";
import { selectComparing } from "@/modules/ohifext/selectors";
import { createStore } from "@/store/configureStore";

describe("compare preference", () => {
  it("flips the stored compare setting on each toggle press", () => {
    const store = createStore();
    const before = selectComparing(store.getState());
    store.dispatch(viewerActions.COMPARE_TOGGLED({ instanceId: "viewer" }));
    expect(selectComparing(store.getState())).toBe(!before);
    expect(store.getState().settings.data.preferences.viewer.autoCompare).toBe(
      !before,
    );
    store.dispatch(
      viewerActions.COMPARE_TOGGLED({ instanceId: "viewer-prior-1" }),
    );
    expect(selectComparing(store.getState())).toBe(before);
  });
});
