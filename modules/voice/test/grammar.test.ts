/**
 * The fast path of voice: control phrases, spoken edits, command phrases and answers to a question,
 * matched without the language model. Breaks if a control phrase stops being recognised in any
 * casing or punctuation, a quote of an edit loses the case it was said in (the report search would
 * miss it), a phrase two commands share runs one of them, or "the second one" stops picking the
 * second choice.
 */
import {
  matchChoice,
  matchControl,
  matchEdit,
  phraseKey,
} from "@/modules/voice/grammar";
import { matchClause, type MatchSources } from "@/modules/voice/matcher";

describe("voice grammar", () => {
  it("compares phrases without case and punctuation", () => {
    expect(phraseKey("  Sign the Report. ")).toBe("sign the report");
  });

  it("recognises control phrases whatever the recogniser's casing", () => {
    expect(matchControl("Stop listening.")).toBe("stopListening");
    expect(matchControl("Scratch that")).toBe("scratchThat");
    expect(matchControl("dictation mode")).toBe("dictationMode");
    expect(matchControl("stop listening to music")).toBeNull();
  });

  it("reads spoken edits, keeping quotes as said", () => {
    expect(matchEdit("New paragraph")).toEqual({ kind: "newParagraph" });
    expect(matchEdit("delete the last sentence")).toEqual({
      kind: "deleteLastSentence",
    });
    expect(matchEdit("Replace Left with right")).toEqual({
      kind: "replace",
      quote: "Left",
      with: "right",
    });
    expect(matchEdit("select mild foraminal narrowing and delete it")).toEqual({
      kind: "selectAndDelete",
      quote: "mild foraminal narrowing",
    });
    expect(matchEdit("select L4-L5")).toEqual({
      kind: "select",
      quote: "L4-L5",
    });
    expect(matchEdit("broad based disc bulge")).toBeNull();
  });

  it("finds a command by its title or short name, and drops names two commands share", () => {
    const sources: MatchSources = {
      schemaOf: () => null,
      names: {
        "report.sign": ["Sign the report", "Sign"],
        "report.undo": ["Undo", "Again"],
        "report.redo": ["Redo", "Again"],
      },
      cases: [],
    };
    expect(matchClause("Sign the report.", sources)?.commandId).toBe(
      "report.sign",
    );
    expect(matchClause("could you sign it please", sources)?.commandId).toBe(
      "report.sign",
    );
    expect(matchClause("undo", sources)?.commandId).toBe("report.undo");
    expect(matchClause("again", sources)).toBeNull();
  });

  it("answers a question by position or by the choice's own words", () => {
    const labels = ["12 Mar 2024", "03 Nov 2022"];
    expect(matchChoice("the second one", labels)).toBe(1);
    expect(matchChoice("12 Mar 2024", labels)).toBe(0);
    expect(matchChoice("the one from 03 Nov 2022 please", labels)).toBe(1);
    expect(matchChoice("third", labels)).toBe(-1);
    expect(matchChoice("open the viewer", labels)).toBe(-1);
  });
});
