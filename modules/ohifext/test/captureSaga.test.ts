/**
 * Key image capture in the viewer window: a viewport with no image drawn yet is tried again before
 * the report hears of a failure, and a lasting failure answers once with its code. Breaks when a
 * capture taken while a slice is still loading fails at once, or when retries never stop.
 */
import { runSaga } from "redux-saga";
import type { AnyAction } from "@reduxjs/toolkit";
import { keyImageActions } from "@/modules/keyimage/reducer";
import { CaptureError } from "@/modules/ohifext/handle";
import { findInstance } from "@/modules/ohifext/instances";
import { captureSaga } from "@/modules/ohifext/sagas";

jest.mock("@/modules/ohifext/instances", () => ({
  ...jest.requireActual("@/modules/ohifext/instances"),
  findInstance: jest.fn(),
}));

jest.mock("@/modules/ohifext/selectors", () => ({
  ...jest.requireActual("@/modules/ohifext/selectors"),
  selectActiveInstanceId: () => "viewer-1",
  selectPriorStudyUids: () => [],
  selectLevelMaps: () => ({}),
}));

jest.mock("@/modules/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

const FRAME = {
  blob: new Blob(["x"], { type: "image/webp" }),
  width: 512,
  height: 512,
  meta: {},
};

const request = keyImageActions.CAPTURE_REQUESTED({
  requestId: "request-1",
  target: { kind: "caret" },
});

const run = async (capture: jest.Mock) => {
  (findInstance as jest.Mock).mockReturnValue({
    instanceId: "viewer-1",
    capture,
  });
  const dispatched: AnyAction[] = [];
  await runSaga(
    {
      dispatch: (action: AnyAction) => dispatched.push(action),
      getState: () => ({}),
    },
    captureSaga,
    request,
  ).toPromise();
  return dispatched;
};

beforeAll(() => {
  global.URL.createObjectURL = jest.fn(() => "blob:frame");
});

beforeEach(() => jest.useRealTimers());

/** A slice still loading draws on the next attempt: one image, no failure. */
test("retries a viewport with no image yet, then captures", async () => {
  const capture = jest
    .fn()
    .mockRejectedValueOnce(new CaptureError("NO_IMAGE", "not drawn"))
    .mockResolvedValueOnce(FRAME);
  const dispatched = await run(capture);
  expect(capture).toHaveBeenCalledTimes(2);
  expect(dispatched.map((action) => action.type)).toEqual([
    keyImageActions.CAPTURED.type,
  ]);
});

/** A viewport that never draws stops after the last repeat and names the reason. */
test("answers NO_IMAGE once the repeats run out", async () => {
  const capture = jest
    .fn()
    .mockRejectedValue(new CaptureError("NO_IMAGE", "not drawn"));
  const dispatched = await run(capture);
  expect(capture).toHaveBeenCalledTimes(4);
  expect(dispatched).toEqual([
    keyImageActions.CAPTURE_FAILED({
      requestId: "request-1",
      code: "NO_IMAGE",
      debug: "not drawn",
    }),
  ]);
}, 10000);

/** A failure no wait can fix (no viewport) answers at once, without repeats. */
test("does not repeat a lasting failure", async () => {
  const capture = jest
    .fn()
    .mockRejectedValue(new CaptureError("NO_VIEWPORT", "gone"));
  const dispatched = await run(capture);
  expect(capture).toHaveBeenCalledTimes(1);
  expect(dispatched[0].payload.code).toBe("NO_VIEWPORT");
});
