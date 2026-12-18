/**
 * Opening a case by its patient's name without the planner: the phrase forms, a missing first or
 * last name, a slip of one letter, and the refusals naming the candidates. Breaks when "open <name>"
 * opens the wrong case, opens one of several namesakes, or swallows another command's words.
 */
import { matchCaseName } from "@/modules/voice/casename";
import { routeUtterance } from "@/modules/voice/route";
import type { MatchSources } from "@/modules/voice/matcher";

const CASES = [
  { id: "a", name: "Tom Cruise" },
  { id: "b", name: "Nicole Kidman" },
  { id: "c", name: "Anna Smith" },
  { id: "d", name: "John Smith" },
];

describe("matchCaseName", () => {
  // Every spoken form of "open this patient's case" opens the same one case.
  it.each([
    "open Tom Cruise",
    "Open tom cruise.",
    "open Tom Cruise's case",
    "open the case of Tom Cruise",
    "open cruise",
    "open Tom",
    "pull up Cruise's case",
    "open Tom Cruse",
    "open tom cruz",
    "open Tom Crews",
  ])("opens the one fitting case for %p", (said) =>
    expect(matchCaseName(said, CASES)).toEqual({ kind: "one", caseId: "a" }),
  );
  // Two patients share the last name: neither is guessed, both are offered.
  it("refuses a name several patients share, naming them", () =>
    expect(matchCaseName("open Smith", CASES)).toEqual({
      kind: "many",
      candidates: ["Anna Smith", "John Smith"],
    }));
  it("opens a namesake once the first name tells them apart", () =>
    expect(matchCaseName("open John Smith's case", CASES)).toEqual({
      kind: "one",
      caseId: "d",
    }));
  // A name no listed patient comes close to is refused, not guessed.
  it("refuses a name nobody has", () =>
    expect(matchCaseName("open the case of Brad Pitt", CASES)).toEqual({
      kind: "none",
      candidates: [],
    }));
  // Other commands starting with "open" stay with the rest of the fast path.
  it.each(["open settings", "open the history panel", "close Tom Cruise"])(
    "leaves %p alone",
    (said) => expect(matchCaseName(said, CASES)).toBeNull(),
  );
});

describe("routeUtterance with a case name", () => {
  const sources: MatchSources = {
    schemaOf: () => undefined,
    names: {},
    cases: CASES,
  };
  const route = (text: string) =>
    routeUtterance({
      text,
      mode: "command",
      question: null,
      sources,
      textBefore: "",
    });
  it("opens the case without the planner", () =>
    expect(route("open Nicole Kidman's case")).toMatchObject({
      kind: "steps",
      source: "fast",
      steps: [{ commandId: "worklist.openCase", args: { caseId: "b" } }],
    }));
  it("refuses an ambiguous name with a row offering each patient", () =>
    expect(route("open Smith")).toEqual({
      kind: "miss",
      reason: "manyCases",
      suggestions: ["open Anna Smith", "open John Smith"],
    }));
});
