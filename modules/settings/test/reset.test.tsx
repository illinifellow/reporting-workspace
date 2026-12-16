/**
 * @file Settings resets: a Reset row puts back exactly what its scope covers, its button spins and
 * then says Done before it comes back, and a changed preference is marked with its own reset to
 * default. Without these a reset that does nothing looks the same as one that worked.
 */
import { act, fireEvent, screen } from "@testing-library/react";
import { SETTINGS_CONFIG } from "@/modules/settings/config";
import { settingsActions } from "@/modules/settings/reducer";
import { SectionRows } from "@/modules/settings/rows";
import { worklistActions } from "@/modules/worklist/reducer";
import { createStore } from "@/store/configureStore";
import { renderWithStore } from "@/test/renderWithStore";

const sectionOf = (id: string) => {
  const section = SETTINGS_CONFIG.sections.find((each) => each.id === id);
  if (!section) throw new Error(`no section ${id}`);
  return section;
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe("reset rows", () => {
  /** The hanging protocol reset must restore the layouts and nothing else. */
  it("puts back the preferences of its scope only", async () => {
    const store = createStore();
    store.dispatch(
      settingsActions.SET_PREFERENCE({
        section: "viewer",
        key: "useLayoutEverywhere",
        value: !SETTINGS_CONFIG.defaults.viewer.useLayoutEverywhere,
      }),
    );
    store.dispatch(
      settingsActions.SET_PREFERENCE({
        section: "viewer",
        key: "autoSync",
        value: !SETTINGS_CONFIG.defaults.viewer.autoSync,
      }),
    );
    store.dispatch(settingsActions.RESET({ scope: "hangingProtocol" }));
    const { viewer } = store.getState().settings.data.preferences;
    expect(viewer.useLayoutEverywhere).toBe(
      SETTINGS_CONFIG.defaults.viewer.useLayoutEverywhere,
    );
    expect(viewer.autoSync).toBe(!SETTINGS_CONFIG.defaults.viewer.autoSync);
  });

  /** The worklist view reset must show on the list at once, not only after a reload. */
  it("brings the worklist back to its first tab and clears the search", async () => {
    const store = createStore();
    store.dispatch(worklistActions.SET_TAB("signed"));
    store.dispatch(worklistActions.SET_QUERY("smith"));
    store.dispatch(settingsActions.RESET({ scope: "worklistView" }));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(store.getState().worklist.ui.tab).not.toBe("signed");
    expect(store.getState().worklist.ui.query).toBe("");
  });

  /** The reader must see the reset run and finish, then get the button back. */
  it("shows the run, then Done, then the button again", async () => {
    renderWithStore(<SectionRows section={sectionOf("viewer")} />);
    const button = screen.getByRole("button", {
      name: /Reset Compare and sync/,
    });
    await act(async () => {
      fireEvent.click(button);
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole("status")).toHaveTextContent("Done");
    await act(async () => {
      await jest.advanceTimersByTimeAsync(SETTINGS_CONFIG.resetSettledMs);
    });
    expect(
      screen
        .getByRole("button", { name: /Reset Compare and sync/ })
        .closest("[data-alternative]"),
    ).toHaveAttribute("data-alternative", "idle");
  });

  /** A changed setting says so and can go back to its default from its own row. */
  it("marks a changed preference and resets it from its row", () => {
    const { store } = renderWithStore(
      <SectionRows section={sectionOf("workflow")} />,
    );
    const toDefault = () =>
      screen.getByRole("button", {
        name: /Put this back to its default: Open the next case/,
      });
    expect(toDefault()).toBeDisabled();
    act(() => {
      store.dispatch(
        settingsActions.SET_PREFERENCE({
          section: "workflow",
          key: "autoNext",
          value: !SETTINGS_CONFIG.defaults.workflow.autoNext,
        }),
      );
    });
    expect(screen.getByLabelText("Changed from the default")).toBeVisible();
    fireEvent.click(toDefault());
    expect(store.getState().settings.data.preferences.workflow.autoNext).toBe(
      SETTINGS_CONFIG.defaults.workflow.autoNext,
    );
  });
});
