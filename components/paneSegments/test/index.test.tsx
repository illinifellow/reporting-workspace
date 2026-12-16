/**
 * Pane header facts: standalone numbers are set apart as values, words and the digits inside a
 * word (a series name like "SAG T2") stay text. Breaks if an image counter stops reading as a value
 * or a series name gets split.
 */
import { render } from "@testing-library/react";
import { valueRuns } from "@/components/paneSegments";

/** @returns The texts of the `.mono` runs of a fact. */
const valuesOf = (text: string) =>
  [...render(<p>{valueRuns(text)}</p>).container.querySelectorAll(".mono")].map(
    (element) => element.textContent,
  );

describe("valueRuns", () => {
  it("sets an image counter apart and leaves a series name whole", () => {
    expect(valuesOf("SAG T2 · image 1/17")).toEqual(["1/17"]);
  });

  it("keeps a fact without numbers as plain text", () => {
    expect(valuesOf("Current")).toEqual([]);
  });
});
