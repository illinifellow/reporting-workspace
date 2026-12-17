/**
 * The head line of a Checks card: where an AI explanation points and what kind of check it is; and
 * how a check is marked in the text. A break here mislabels cards (a typo shown as wording), loses
 * the place chip, draws a remark with no edit as if it had a fix, or colours a mark unlike its card.
 */
import {
  CHECK_KINDS_CONFIG,
  type CheckKind,
  colorOfKind,
  lateralityMarkOf,
  sectionOf,
  suggestionMarkOf,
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

  /** A fix or deletion has a concrete edit and gets the strong mark; a remark only the quiet one. */
  it("marks a suggestion by its edit, coloured by its kind", () => {
    expect(
      suggestionMarkOf({ kind: "fix", explanation: "a dictation error" }),
    ).toEqual({ highlight: "fixable", color: colorOfKind("typo") });
    expect(
      suggestionMarkOf({ kind: "delete", explanation: "repeated text" }),
    ).toEqual({ highlight: "fixable", color: colorOfKind("stray") });
    expect(
      suggestionMarkOf({
        kind: "remark",
        explanation: "contradicts the impression",
      }),
    ).toEqual({ highlight: "warning", color: colorOfKind("contradiction") });
  });

  /** A laterality remark with a replacement (one or two choices) has a fix; an advisory does not. */
  it("marks a laterality remark by whether it proposes text", () => {
    const side = colorOfKind(CHECK_KINDS_CONFIG.laterality);
    expect(lateralityMarkOf({ fixes: [{}] })).toEqual({
      highlight: "fixable",
      color: side,
    });
    expect(lateralityMarkOf({ fixes: [{}, {}] }).highlight).toBe("fixable");
    expect(lateralityMarkOf({ fixes: [] })).toEqual({
      highlight: "warning",
      color: side,
    });
    expect(lateralityMarkOf({}).highlight).toBe("warning");
  });

  /** Every kind has its own colour, so a mark names its kind at a glance, and the editor keeps it. */
  it("gives every kind its own colour", () => {
    const kinds: CheckKind[] = [
      "typo",
      "stray",
      "wording",
      "remark",
      "side",
      "contradiction",
      "terminology",
      "missing",
      "image",
    ];
    const colors = kinds.map(colorOfKind);
    expect(new Set(colors).size).toBe(kinds.length);
    // The editor splits a mark's style on commas: a colour with one would lose its value.
    for (const color of colors) expect(color).not.toContain(",");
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

describe("the side kind", () => {
  /** A bare "left" in its everyday sense must not make a stray-text note a laterality check. */
  it("keeps a note that says text was left in the report out of the side kind", () => {
    expect(
      suggestionKindOf(
        "remark",
        "Keyboard mashing left in the report after the impression.",
      ),
    ).not.toBe("side");
  });

  /** A side phrase still names the side kind. */
  it("names a wrong-side note a side check", () => {
    expect(
      suggestionKindOf(
        "fix",
        "The wrong side is named for the foraminal stenosis.",
      ),
    ).toBe("side");
  });
});
