/**
 * @file The not-found decision for a case address: a malformed id or a case the server refuses
 * (absent, someone else's) is marked missing once and nothing opens, so no pane asks for it and no
 * toast tells the reader to try again; a listed or existing case opens as before. Breaks when an
 * address cut short reaches the panes, or a refused case opens the workspace with stuck panes.
 */
import { runSaga } from "redux-saga";
import type { AnyAction } from "@reduxjs/toolkit";
import {
  CASE_ID_LENGTH,
  caseIdFromBytes,
  isCaseId,
  isMissingCaseStatus,
  randomCaseId,
} from "@/modules/case/id";
import {
  CASE_INITIAL_STATE,
  caseActions,
  caseSlice,
} from "@/modules/case/reducer";
import { ApiRequestError } from "@/modules/http";
import { apiRequest } from "@/modules/http";
import { openCaseSaga } from "@/modules/worklist/sagas";
import { worklistActions } from "@/modules/worklist/reducer";
import { resolveWelcomeState } from "@/modules/workstation/components/welcome";

const VALID_ID = "vTXjVpoCB3o";

/** What the stubbed server does for a case read: answer, refuse, or record that it was asked. */
interface Server {
  answer?: () => Promise<unknown>;
  asked: number;
}

/**
 * Runs the open saga for one id against a state whose worklist has listed `listed`; every read of
 * the API goes to `server` instead of the network.
 *
 * @param id - The id to open.
 * @param server - The stubbed server.
 * @param listed - Ids the worklist holds.
 * @returns The types of the actions the saga put.
 */
const open = async (id: string, server: Server, listed: string[] = []) => {
  const dispatched: AnyAction[] = [];
  await runSaga(
    {
      dispatch: (action: AnyAction) => dispatched.push(action),
      getState: () => ({
        case: { data: { openId: null } },
        worklist: {
          data: {
            cases: Object.fromEntries(listed.map((key) => [key, { id: key }])),
          },
        },
      }),
      effectMiddlewares: [
        (next) => (effect) => {
          const call = effect as { type?: string; payload?: { fn?: unknown } };
          if (call.type === "CALL" && call.payload?.fn === apiRequest) {
            server.asked += 1;
            next((server.answer ?? (() => Promise.resolve({})))());
            return;
          }
          next(effect);
        },
      ],
    },
    openCaseSaga,
    worklistActions.OPEN_CASE(id),
  ).toPromise();
  return dispatched.map((action) => action.type);
};

/** @returns A stub server that refuses with `status`. */
const refusing = (status: number, code: string): Server => ({
  asked: 0,
  answer: () =>
    Promise.reject(
      new ApiRequestError(status, code as never, null, null, null),
    ),
});

describe("case id shape", () => {
  it("accepts a short base62 id and refuses an address cut short, mistyped or a UUID", () => {
    expect(isCaseId(VALID_ID)).toBe(true);
    expect(isCaseId(VALID_ID.slice(0, -1))).toBe(false);
    expect(isCaseId(`${VALID_ID}x`)).toBe(false);
    expect(isCaseId(`${VALID_ID.slice(0, -1)}-`)).toBe(false);
    expect(isCaseId("39d7dbe7-d933-420c-a541-70bc414dfab1")).toBe(false);
    expect(isCaseId("")).toBe(false);
  });

  it("builds ids of the configured shape from random or digest bytes", () => {
    const ids = new Set(Array.from({ length: 200 }, randomCaseId));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(isCaseId(id)).toBe(true);
    expect(caseIdFromBytes(new Uint8Array(CASE_ID_LENGTH))).toBe(
      "0".repeat(CASE_ID_LENGTH),
    );
    expect(() => caseIdFromBytes(new Uint8Array(3))).toThrow(/3 bytes/);
  });

  it("treats absent, forbidden and refused ids as missing, and faults as worth retrying", () => {
    expect([404, 403, 422].every(isMissingCaseStatus)).toBe(true);
    expect([0, 401, 500, 503].some(isMissingCaseStatus)).toBe(false);
  });
});

describe("opening a case from its address", () => {
  it("marks a malformed id missing without any request", async () => {
    const server: Server = { asked: 0 };
    expect(await open("39d7dbe7-d933-420c-a541", server)).toEqual([
      caseActions.MISSING.type,
    ]);
    expect(server.asked).toBe(0);
  });

  it("marks a case the server does not have, or refuses, missing and opens nothing", async () => {
    expect(await open(VALID_ID, refusing(404, "NOT_FOUND"))).toEqual([
      caseActions.MISSING.type,
    ]);
    expect(await open(VALID_ID, refusing(403, "CASE_FORBIDDEN"))).toEqual([
      caseActions.MISSING.type,
    ]);
  });

  it("opens a case the server has, after one check", async () => {
    const server: Server = { asked: 0 };
    expect(await open(VALID_ID, server)).toContain(caseActions.OPENED.type);
    expect(server.asked).toBe(1);
  });

  it("opens a listed case at once, without asking the server", async () => {
    const server: Server = { asked: 0 };
    expect(await open(VALID_ID, server, [VALID_ID])).toContain(
      caseActions.OPENED.type,
    );
    expect(server.asked).toBe(0);
  });

  it("still opens on a server fault, so the panes report that fault themselves", async () => {
    expect(await open(VALID_ID, refusing(500, "INTERNAL_ERROR"))).toContain(
      caseActions.OPENED.type,
    );
  });
});

describe("missing case state", () => {
  it("is cleared by opening another case or going back", () => {
    const missing = caseSlice.reducer(
      CASE_INITIAL_STATE,
      caseActions.MISSING({ id: "123123" }),
    );
    expect(missing.data).toMatchObject({ openId: null, missingId: "123123" });
    expect(
      caseSlice.reducer(missing, caseActions.OPENED({ id: VALID_ID })).data
        .missingId,
    ).toBeNull();
    expect(
      caseSlice.reducer(missing, caseActions.CLOSED()).data.missingId,
    ).toBeNull();
  });

  it("puts the welcome screen in its not-found state only while no case is open", () => {
    expect(resolveWelcomeState(null, undefined, "123123")).toEqual({
      kind: "missing",
    });
    expect(resolveWelcomeState(VALID_ID, undefined, "123123").kind).toBe(
      "case",
    );
    expect(resolveWelcomeState(null, undefined, null)).toEqual({
      kind: "noCase",
    });
  });
});
