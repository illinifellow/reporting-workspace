/**
 * The dictation normaliser and the routing of a finished phrase. Breaks if spoken punctuation or
 * breaks reach the report as words, a spine level said as letters and numbers is not written as a
 * level, a sentence does not start with a capital, dictated text glues to the word before the caret,
 * a character the report refuses gets through, or a phrase goes the wrong way (dictation typed as a
 * command, a command phrase sent to the language model, "cancel" run as a step).
 */
import { normaliseDictation } from "@/modules/voice/dictation";
import type { MatchSources } from "@/modules/voice/matcher";
import { routeUtterance } from "@/modules/voice/route";

describe("dictation normaliser", () => {
  it("writes a dictated finding as report text", () => {
    expect(
      normaliseDictation(
        "L four five broad based disc bulge with mild right foraminal narrowing period",
        "",
      ),
    ).toBe("L4–L5 broad based disc bulge with mild right foraminal narrowing.");
  });

  it("writes levels said in every common way", () => {
    expect(normaliseDictation("at L5 S1", "x ")).toBe("at L5–S1");
    expect(normaliseDictation("at l 4 5", "x ")).toBe("at L4–L5");
    expect(normaliseDictation("at L4-5", "x ")).toBe("at L4–L5");
    expect(normaliseDictation("at C six", "x ")).toBe("at C6");
  });

  it("continues the text before the caret with one space and its own case", () => {
    expect(normaliseDictation("and mild left narrowing", "Disc bulge")).toBe(
      " and mild left narrowing",
    );
    expect(
      normaliseDictation("no stenosis period", "Alignment is normal."),
    ).toBe(" No stenosis.");
  });

  it("turns spoken breaks and marks into text", () => {
    expect(
      normaliseDictation(
        "normal period new paragraph impression colon stable",
        "",
      ),
    ).toBe("Normal.\n\nImpression: stable");
    expect(normaliseDictation("mild comma stable", "")).toBe("Mild, stable");
  });

  it("drops characters the report refuses", () => {
    expect(normaliseDictation("стеноз mild", "")).toBe("Mild");
  });
});

describe("phrase routing", () => {
  const sources: MatchSources = {
    schemaOf: (commandId) => (commandId === "report.sign" ? null : undefined),
    names: { "report.sign": ["Sign the report"] },
    cases: [],
  };
  const route = (text: string, mode: "command" | "dictation") =>
    routeUtterance({ text, mode, question: null, sources, textBefore: "" });

  it("writes dictation at the caret in dictation mode", () => {
    expect(route("mild bulge period", "dictation")).toEqual({
      kind: "steps",
      source: "fast",
      answered: false,
      rest: "",
      steps: [
        { commandId: "report.text.insert", args: { text: "Mild bulge." } },
      ],
    });
  });

  it("runs a command phrase at once in command mode and sends the rest to the planner", () => {
    expect(route("Sign the report", "command")).toMatchObject({
      kind: "steps",
      steps: [{ commandId: "report.sign" }],
    });
    expect(route("open the case of Jane Doe", "command")).toEqual({
      kind: "plan",
    });
  });

  it("answers control phrases and edits in any mode", () => {
    expect(route("cancel", "dictation")).toEqual({ kind: "cancel" });
    expect(route("command mode", "dictation")).toMatchObject({
      steps: [{ commandId: "voice.mode.command" }],
    });
    expect(route("replace left with right", "dictation")).toMatchObject({
      steps: [
        {
          commandId: "report.text.replace",
          args: { quote: "left", with: "right" },
        },
      ],
    });
  });

  it("takes a phrase that picks a choice as the answer to the waiting question", () => {
    const question = {
      utteranceId: "u1",
      text: "Which prior?",
      choices: [
        { label: "12 Mar 2024", steps: [{ commandId: "report.history" }] },
        { label: "03 Nov 2022", steps: [{ commandId: "report.pdf" }] },
      ],
    };
    expect(
      routeUtterance({
        text: "the second one",
        mode: "command",
        question,
        sources,
        textBefore: "",
      }),
    ).toEqual({
      kind: "steps",
      source: "ai",
      answered: true,
      rest: "",
      steps: [{ commandId: "report.pdf" }],
    });
  });
});
