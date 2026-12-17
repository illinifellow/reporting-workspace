/**
 * @file The React delivery of the guard: the app-root provider makes it from the signed-in role,
 * `useGuard` hands it out. Guards the provider drifting from `createGuard`, a reader seeing a tool
 * before or after his role lands, and a consumer outside the provider getting a grant nobody made.
 */
import { render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { GuardProvider, useGuard } from "@/modules/guard/context";
import { userActions } from "@/modules/user/reducer";
import { createStore } from "@/store/configureStore";

/**
 * Prints demo reset (testers only), cases.read (every reader) and a case-state rule.
 *
 * @returns An `output` with the three answers joined by `|`.
 */
const Probe = () => {
  const can = useGuard();
  return (
    <output>
      {String(can("demo.reset"))}|{String(can("cases.read"))}|
      {String(can("report.edit", { status: "draft" }))}
    </output>
  );
};

/**
 * @param role - The signed-in role, or `null` for none loaded.
 * @returns What the probe printed inside the provider.
 */
const readInside = (role: string | null) => {
  const store = createStore();
  if (role)
    store.dispatch(
      userActions.GET_ME_SUCCESS({
        user: {
          id: "1",
          displayName: "A",
          handle: "a",
          title: null,
          organization: null,
          avatarSeed: "a",
          timezone: null,
        },
        role,
        capabilities: [],
        allCapabilities: [],
      }),
    );
  render(
    <Provider store={store}>
      <GuardProvider>
        <Probe />
      </GuardProvider>
    </Provider>,
  );
  return screen.getByRole("status").textContent;
};

/** The guard provider. */
describe("GuardProvider", () => {
  /** Pins a radiologist's tools, demo reset included; fails when he loses it or his cases. */
  it("serves a radiologist his own tools", () => {
    expect(readInside("radiologist")).toBe("true|true|true");
  });

  /** Pins a role rule granted by the role; fails when a tester is refused demo reset. */
  it("grants a role rule by the user's role", () => {
    expect(readInside("tester")).toBe("true|true|true");
  });

  /** An unknown role fails every role rule; case-state rules still answer. */
  it("grants no role rule while the role is unknown", () => {
    expect(readInside(null)).toBe("false|false|true");
  });

  /** Pins no role rule granted outside the provider; fails when it passes. */
  it("grants no role rule outside the provider", () => {
    render(<Probe />);
    expect(screen.getByRole("status").textContent).toBe("false|false|true");
  });
});
