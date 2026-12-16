/**
 * @file Session renewal in place: a read refused with 401 waits for the sign-in and is sent again,
 * so a lapsed session never throws the reader out of the open case; the sign-in request keeps its
 * own 401.
 */
import { apiRequest, ApiRequestError } from "@/modules/http";
import {
  completeSessionRenewal,
  isSessionRenewalPending,
} from "@/modules/reauth";

/** @returns A fetch answer with the status and JSON body. */
const answer = (status: number, body: unknown) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
    headers: new Headers(),
  }) as unknown as Response;

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock;
});

describe("apiRequest under a lapsed session", () => {
  /** The core promise: the request resolves with the answer after the sign-in, not with an error. */
  it("waits for the sign-in and sends the request again", async () => {
    fetchMock
      .mockResolvedValueOnce(answer(401, {}))
      .mockResolvedValueOnce(answer(200, { cases: 3 }));
    const request = apiRequest<{ cases: number }>("/api/cases");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(isSessionRenewalPending()).toBe(true);
    completeSessionRenewal();
    await expect(request).resolves.toEqual({ cases: 3 });
    expect(isSessionRenewalPending()).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  /** A wrong password must be said on the sign-in card, never answered with another cover. */
  it("keeps the 401 of the sign-in itself", async () => {
    fetchMock.mockResolvedValueOnce(answer(401, {}));
    await expect(
      apiRequest("/api/session", { method: "POST", body: { password: "x" } }),
    ).rejects.toBeInstanceOf(ApiRequestError);
    expect(isSessionRenewalPending()).toBe(false);
  });

  /** A request the page gave up on (closed case) must not hang until the sign-in. */
  it("rejects a waiting request when it is aborted", async () => {
    fetchMock.mockResolvedValueOnce(answer(401, {}));
    const controller = new AbortController();
    const request = apiRequest("/api/cases", { signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 0));
    controller.abort();
    await expect(request).rejects.toBeDefined();
    completeSessionRenewal();
  });
});
