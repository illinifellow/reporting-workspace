/**
 * @file Command palette: Escape closes it, through its exit motion. Breaks when a closed palette
 * stays on screen or never unmounts.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
// By its index: `modules/command/palette.yaml` shares the folder's name.
import { CommandPalette } from "@/modules/command/palette/index";
import { commandActions } from "@/modules/command/reducer";
import { LocaleProvider } from "@/modules/i18n";
import { createStore } from "@/store/configureStore";

describe("CommandPalette", () => {
  it("closes on Escape", async () => {
    const store = createStore();
    render(
      <Provider store={store}>
        <LocaleProvider>
          <CommandPalette />
        </LocaleProvider>
      </Provider>,
    );
    act(() => void store.dispatch(commandActions.SET_PALETTE_OPEN(true)));
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(store.getState().command.ui.paletteOpen).toBe(false);
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
