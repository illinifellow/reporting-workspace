/**
 * What the hover note over a "please re-check" phrase says: the highlight id resolves to its open
 * remark (laterality or AI review) and the remark to its title, explanation and proposed edits.
 * Catches a note for a remark already dismissed, a note on a highlight of another kind, and a note
 * that loses the explanation or the proposed fix the Checks card shows.
 */
import type { AssistSuggestion } from "@/modules/assist/reducer";
import type { LateralityIssue } from "@/modules/laterality/analyze";
import { resolveLateralityStrings } from "@/modules/laterality/strings";
import {
  explainHighlight,
  selectHighlightSource,
} from "@/modules/report/explain";
import { resolveReportStrings } from "@/modules/report/strings";
import type { RootState } from "@/store/state";

const ISSUE: LateralityIssue = {
  id: "findingsConclusion:2:right",
  rule: "findingsConclusion",
  severity: "warning",
  blockIndex: 2,
  quote: "right",
  params: {
    expected: "left",
    found: "right",
    structure: "foraminal stenosis",
    level: "L4-5",
    section: "conclusion",
  },
  fixes: [{ label: "fix", blockIndex: 2, quote: "right", replacement: "left" }],
};

const SUGGESTION: AssistSuggestion = {
  id: "review-3-0",
  kind: "fix",
  quote: "mild stenosys",
  problem: "Misspelt word",
  replacement: "mild stenosis",
};

/** A root state holding the given remarks, `dismissed` laterality ids closed. */
const stateWith = (dismissed: string[] = []) =>
  ({
    laterality: { data: { issues: [ISSUE], dismissed } },
    assist: { data: { suggestions: [SUGGESTION] } },
  }) as unknown as RootState;

const STRINGS = {
  report: resolveReportStrings("en"),
  laterality: resolveLateralityStrings("en"),
};

describe("selectHighlightSource", () => {
  it("resolves a laterality highlight to its open remark", () => {
    expect(
      selectHighlightSource(stateWith(), `laterality:${ISSUE.id}`),
    ).toEqual({ source: "laterality", issue: ISSUE });
  });

  it("resolves an AI review highlight to its suggestion", () => {
    expect(selectHighlightSource(stateWith(), "assist:review-3-0")).toEqual({
      source: "assist",
      suggestion: SUGGESTION,
    });
  });

  it("finds nothing for a dismissed remark, another kind or no id", () => {
    expect(
      selectHighlightSource(stateWith([ISSUE.id]), `laterality:${ISSUE.id}`),
    ).toBeNull();
    expect(selectHighlightSource(stateWith(), "added-x1-abc")).toBeNull();
    expect(selectHighlightSource(stateWith(), null)).toBeNull();
  });
});

describe("explainHighlight", () => {
  it("words a laterality remark with its explanation and fix", () => {
    const explanation = explainHighlight(
      { source: "laterality", issue: ISSUE },
      STRINGS,
    );
    expect(explanation.title).toBe("Left and right disagree");
    expect(explanation.body).toContain("L4-5");
    expect(explanation.proposals).toEqual(["Change to left"]);
  });

  it("words an AI suggestion with its problem and replacement", () => {
    expect(
      explainHighlight({ source: "assist", suggestion: SUGGESTION }, STRINGS),
    ).toEqual({
      title: "Misspelt word",
      proposals: ["Replace with “mild stenosis”"],
    });
  });

  it("proposes nothing for a remark without wording", () => {
    expect(
      explainHighlight(
        {
          source: "assist",
          suggestion: { ...SUGGESTION, kind: "remark", replacement: "" },
        },
        STRINGS,
      ).proposals,
    ).toEqual([]);
  });
});
