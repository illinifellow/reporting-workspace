/**
 * When the report's side panel opens and closes on its own: a manual review opens Checks only when
 * it found something, and a panel opened on one case does not follow the reader to the next case.
 * Catches a clean review popping an empty Checks panel, and a panel left over from the previous case
 * that looks as if the automatic review of the new case had opened it.
 */
import { assistActions } from "@/modules/assist/reducer";
import { reviewSaga } from "@/modules/assist/sagas";
import {
  REPORT_INITIAL_STATE,
  reportActions,
  reportSlice,
  type ReportState,
} from "@/modules/report/reducer";

const CASE = "Bx7kQ2mZpLw";
const OTHER = "Qp3nV8rTsYk";

/** A report state with the given case open and the given side panel shown. */
const openWith = (
  caseId: string,
  panel: ReportState["ui"]["panel"],
): ReportState => {
  const state = structuredClone(REPORT_INITIAL_STATE);
  state.data.caseId = caseId;
  state.ui.panel = panel;
  return state;
};

/** The effects a manual review puts after the server answered with `count` suggestions. */
const reviewEffectsAfterAnswer = (count: number) => {
  const saga = reviewSaga() as Generator<unknown, void, unknown>;
  saga.next(); // select the report
  saga.next(openWith(CASE, null)); // POST_REVIEW
  saga.next(); // SET_STRIP reviewing
  saga.next(); // call flushSaga
  saga.next(null); // call the review request
  const answer = {
    seq: 4,
    suggestions: Array.from({ length: count }, (_, index) => ({
      quote: `quote ${index}`,
      blockIndex: 0,
      problem: "problem",
      replacement: null,
    })),
  };
  const puts: unknown[] = [];
  let step = saga.next(answer);
  // Collect the puts up to the highlight call that follows them.
  while (!step.done && (step.value as { type?: string }).type === "PUT") {
    puts.push((step.value as { payload: { action: unknown } }).payload.action);
    step = saga.next();
  }
  return puts as { type: string; payload: unknown }[];
};

describe("side panel across cases", () => {
  /** Opening another case closes the panel the reader had open on the previous one. */
  it("closes the side panel when a different case opens", () => {
    const next = reportSlice.reducer(
      openWith(CASE, "checks"),
      reportActions.GET_REPORT({ caseId: OTHER }),
    );
    expect(next.ui.panel).toBeNull();
  });

  /** Opening the same case again (a reload) keeps the panel the reader opened. */
  it("keeps the side panel when the same case opens again", () => {
    const next = reportSlice.reducer(
      openWith(CASE, "history"),
      reportActions.GET_REPORT({ caseId: CASE }),
    );
    expect(next.ui.panel).toBe("history");
  });
});

describe("manual review and the Checks panel", () => {
  /** Findings: the Checks panel opens with them. */
  it("opens Checks when the review found something", () => {
    const puts = reviewEffectsAfterAnswer(2);
    expect(puts[0].type).toBe(assistActions.POST_REVIEW_SUCCEEDED.type);
    expect(puts).toContainEqual(reportActions.SET_PANEL("checks"));
  });

  /** Nothing found: only the strip says so, the side panel is left alone. */
  it("leaves the side panel alone when the review found nothing", () => {
    const puts = reviewEffectsAfterAnswer(0);
    expect(puts.map((action) => action.type)).not.toContain(
      reportActions.SET_PANEL.type,
    );
    expect(puts).toContainEqual(
      reportActions.SET_STRIP({
        key: "reviewClean",
        tone: "default",
        params: { count: 0 },
      }),
    );
  });
});
