/**
 * The head line of a Checks card: where an AI explanation points and what kind of check it is. A
 * break here mislabels cards (a typo shown as wording) or loses the place chip.
 */
import {
  sectionOf,
  splitPlace,
  suggestionKindOf,
} from "@/modules/report/checkKinds";

describe("checkKinds", () => {
  /** The review opens its explanation with the place; the card shows it as a chip, the rest below. */
  it("splits the place off an explanation", () => {
    expect(
      splitPlace(
        "Findings, C2-3: 'moderate based' is probably a dictation error for 'broad-based'.",
      ),
    ).toEqual({
      where: "Findings · C2-3",
      text: "'moderate based' is probably a dictation error for 'broad-based'.",
    });
    expect(splitPlace("No place here.")).toEqual({
      where: null,
      text: "No place here.",
    });
  });

  /** The kind comes from the edit, refined by the explanation's words. */
  it("names the kind of a suggestion", () => {
    expect(suggestionKindOf("fix", "probably a dictation error")).toBe("typo");
    expect(suggestionKindOf("fix", "reads awkwardly")).toBe("wording");
    expect(suggestionKindOf("delete", "a typo repeated")).toBe("stray");
    expect(suggestionKindOf("remark", "contradicts the impression")).toBe(
      "contradiction",
    );
    expect(suggestionKindOf("remark", "worth a look")).toBe("remark");
  });

  /** A block's section is the nearest heading at or before it. */
  it("finds the section of a block", () => {
    const document = {
      type: "doc" as const,
      content: [
        { type: "paragraph" as const },
        {
          type: "heading" as const,
          content: [{ type: "text" as const, text: "Findings" }],
        },
        { type: "paragraph" as const },
      ],
    };
    expect(sectionOf(document as never, 2)).toBe("Findings");
    expect(sectionOf(document as never, 0)).toBeNull();
  });
});
