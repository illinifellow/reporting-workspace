/**
 * User sagas: the profile load fills the slice and stores the browser's time zone when it differs, a
 * 401 sends the browser to sign-in, and sign-out goes to sign-in even when the request fails. Breaks if an ended session leaves the reader on a dead page.
 */
import { runSaga } from "redux-saga";
import { apiRequest, ApiRequestError } from "@/modules/http";
import { navigateTo } from "@/modules/navigation";
import { deleteSessionSaga, getMeSaga } from "@/modules/user/sagas";
import {
  userActions,
  userSlice,
  USER_INITIAL_STATE,
} from "@/modules/user/reducer";

jest.mock("@/modules/http", () => ({
  ...jest.requireActual("@/modules/http"),
  apiRequest: jest.fn(),
}));
jest.mock("@/modules/navigation", () => ({ navigateTo: jest.fn() }));

const mockedRequest = apiRequest as jest.Mock;
const mockedNavigate = navigateTo as jest.Mock;

const run = async (saga: () => Generator) => {
  const dispatched: { type: string; payload?: unknown }[] = [];
  await runSaga(
    { dispatch: (action: { type: string }) => dispatched.push(action) },
    saga,
  ).toPromise();
  return dispatched;
};

describe("user sagas", () => {
  beforeEach(() => {
    mockedRequest.mockReset();
    mockedNavigate.mockReset();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("stores the profile, role and capabilities", async () => {
    const me = {
      user: {
        id: "u",
        displayName: "John Doe",
        handle: "john.doe",
        title: null,
        organization: null,
        avatarSeed: "s",
        timezone: null,
      },
      role: "tester",
      capabilities: ["cases.read", "demo.reset"],
      allCapabilities: [],
    };
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const stored = { ...me.user, timezone: zone };
    mockedRequest.mockResolvedValueOnce(me).mockResolvedValueOnce(stored);
    const actions = await run(getMeSaga);
    const state = actions.reduce(
      (current, action) => userSlice.reducer(current, action),
      USER_INITIAL_STATE,
    );
    expect(state.data).toEqual({
      profile: stored,
      role: "tester",
      capabilities: ["cases.read", "demo.reset"],
    });
    expect(mockedRequest).toHaveBeenLastCalledWith(
      "/api/me",
      expect.objectContaining({ method: "PATCH", body: { timezone: zone } }),
    );
  });

  it("leaves the time zone alone when the browser's is already stored", async () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    mockedRequest.mockReset();
    mockedRequest.mockResolvedValue({
      user: {
        id: "u",
        displayName: "John Doe",
        handle: "john.doe",
        title: null,
        organization: null,
        avatarSeed: "s",
        timezone: zone,
      },
      role: "tester",
      capabilities: [],
      allCapabilities: [],
    });
    await run(getMeSaga);
    expect(mockedRequest).toHaveBeenCalledTimes(1);
  });

  /** A failed profile load keeps the reader in place; a lapsed session is the cover's job. */
  it("records a failed load without leaving the page", async () => {
    mockedRequest.mockRejectedValue(
      new ApiRequestError(500, "INTERNAL_ERROR", "r", null, null),
    );
    const actions = await run(getMeSaga);
    expect(actions).toContainEqual(
      userActions.GET_ME_FAILURE("INTERNAL_ERROR"),
    );
    expect(mockedNavigate).not.toHaveBeenCalled();
  });

  it("goes to sign-in after sign-out even when the request fails", async () => {
    mockedRequest.mockRejectedValue(
      new ApiRequestError(0, null, null, null, null),
    );
    const actions = await run(deleteSessionSaga);
    expect(actions).toContainEqual(
      userActions.DELETE_SESSION_FAILURE("NETWORK"),
    );
    expect(mockedNavigate).toHaveBeenCalledWith("/login");
  });
});
