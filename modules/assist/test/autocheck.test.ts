/**
 * Scheduling of the automatic AI review: it waits for the idle pause, runs only on a changed,
 * editable, idle report past any back-off, and reads the report's text the way the review sees it.
 * Catches a review fired per keystroke, on unchanged text, during another review or while the server
 * still refuses for too many requests.
 */
import { delay } from "redux-saga/effects";
import {
  autoCheckSaga,
  plainTextOf,
  shouldAutoCheck,
  type AutoCheckGate,
} from "@/modules/assist/sagas/autocheck";
import { REPORT_CONFIG } from "@/modules/report/config";

const OPEN: AutoCheckGate = {
  enabled: true,
  editable: true,
  busy: false,
  text: "Mild disc bulge.",
  lastText: null,
  now: 1000,
  backoffUntil: 0,
};

describe("automatic review gate", () => {
  it("runs on a changed, editable, idle report", () => {
    expect(shouldAutoCheck(OPEN)).toBe(true);
  });

  it.each<[string, Partial<AutoCheckGate>]>([
    ["switched off", { enabled: false }],
    ["read-only here", { editable: false }],
    ["another review in flight", { busy: true }],
    ["text unchanged since the last check", { lastText: "Mild disc bulge." }],
    ["still backing off after a rate limit", { backoffUntil: 2000 }],
    ["empty report", { text: "  " }],
  ])("skips when %s", (_name, change) => {
    expect(shouldAutoCheck({ ...OPEN, ...change })).toBe(false);
  });
});

describe("automatic review scheduling", () => {
  // Run under takeLatest on every edit: the wait comes first, so a new edit cancels it and only
  // the last pause runs a review.
  it("waits for the configured idle pause before anything else", () => {
    const saga = autoCheckSaga();
    expect(saga.next().value).toEqual(delay(REPORT_CONFIG.autoCheck.idleMs));
  });

  it("is configured to wait ten seconds", () => {
    expect(REPORT_CONFIG.autoCheck.idleMs).toBe(10000);
  });
});

describe("plain text of a report", () => {
  it("joins blocks with newlines and keeps hard breaks", () => {
    expect(
      plainTextOf({
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "A" }] },
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      { type: "text", text: "B" },
                      { type: "hardBreak" },
                      { type: "text", text: "C" },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      }),
    ).toBe("A\nB\nC");
  });
});
