/**
 * What a version's History row reports: characters added and removed and the words they touch. Breaks
 * when typing into a word reads as a removed word, or the quote stops showing the changed words.
 */
import { textChanges } from "@/server/report/document";

describe("textChanges", () => {
  it("counts letters typed into a word as added characters only and quotes the word", () => {
    expect(textChanges("Mild disc bulge.", "Mild disc bulgesss.")).toEqual({
      charsAdded: 3,
      charsRemoved: 0,
      excerpt: "+bulgesss.",
    });
  });

  it("counts a deletion as removed characters only", () => {
    expect(textChanges("No acute fracture.", "No fracture.")).toEqual({
      charsAdded: 0,
      charsRemoved: 6,
      excerpt: "−acute",
    });
  });

  it("quotes a replacement as old and new words", () => {
    const changes = textChanges("Severe stenosis.", "Moderate stenosis.");
    expect(changes.excerpt).toBe("−Severe → +Moderate");
    expect(changes.charsAdded).toBeGreaterThan(0);
    expect(changes.charsRemoved).toBeGreaterThan(0);
  });

  it("caps a long quote with an ellipsis", () => {
    const { excerpt } = textChanges("", "word ".repeat(100));
    expect(excerpt.length).toBeLessThanOrEqual(120);
    expect(excerpt.endsWith("…")).toBe(true);
  });

  it("quotes nothing when nothing changed", () => {
    expect(textChanges("Same.", "Same.").excerpt).toBe("");
  });
});
