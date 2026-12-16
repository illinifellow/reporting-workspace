/**
 * @file components/settingRow/test — the row that states a setting and explains it.
 *
 * TWO PROMISES ARE PINNED HERE, and both are invisible on screen when broken.
 *
 * THE EXPLANATION IS ONE STRING AND RENDERS AS HTML. A setting that names a technique
 * needs a link to what that technique is, and the link belongs INSIDE the sentence in
 * the strings file — not assembled out of elements at the call site, which splits one
 * sentence between a translator's file and a component and makes it untranslatable as
 * a sentence. A row that printed the tags as text, or that stripped them, would look
 * wrong to a reader and fine to every test that only asks whether the words are there.
 *
 * THE CONTROL IS TIED TO THE EXPLANATION. The row owns the element carrying the
 * sentence and hands its id to the control, so a screen reader announces the sentence
 * a sighted reader sees. Printed near the control instead of associated with it, it
 * looks identical and announces nothing.
 *
 * The empty-description case guards row rhythm: an empty sentence must render NO
 * element, because an empty one left a blank line under the label and made the row
 * taller than its neighbours for nothing.
 */
import { render, screen } from "@testing-library/react";
import SettingRow from "@/components/settingRow";

/** The setting row's description: links, accessible description and absence. */
describe("SettingRow", () => {
  /** Pins an anchor in the description rendered as a link; fails when its markup prints as text. */
  it("renders an anchor written into the description, rather than printing its markup", () => {
    render(
      <SettingRow
        label={"Bionic reading"}
        description={
          'Bolds the head of each word. <a href="https://example.test/aid">Read more</a>'
        }
      >
        {() => <button type={"button"}>{"Toggle"}</button>}
      </SettingRow>,
    );
    const link = screen.getByRole("link", { name: "Read more" });
    expect(link).toHaveAttribute("href", "https://example.test/aid");
    // The tags are markup, not copy: nothing on screen may contain a literal "<a".
    expect(document.body.textContent).not.toContain("<a");
  });

  /** Pins the control described by the sentence; fails when `aria-describedby` is missing. */
  it("describes the control by the sentence, so the explanation is announced and not just drawn", () => {
    render(
      <SettingRow label={"Pin active case"} description={"Stays first."}>
        {(descriptionId) => (
          <button type={"button"} aria-describedby={descriptionId}>
            {"Toggle"}
          </button>
        )}
      </SettingRow>,
    );
    const describedById = screen
      .getByRole("button")
      .getAttribute("aria-describedby");
    expect(describedById).toBeTruthy();
    expect(document.getElementById(describedById as string)).toHaveTextContent(
      "Stays first.",
    );
  });

  /** Pins no sentence element for an empty description; fails when an empty one renders. */
  it("draws no sentence element at all when the label says the whole thing", () => {
    const { container } = render(
      <SettingRow label={"Theme"} description={""}>
        {(descriptionId) => (
          <button type={"button"} aria-describedby={descriptionId}>
            {"Toggle"}
          </button>
        )}
      </SettingRow>,
    );
    expect(container.querySelector(".description")).toBeNull();
  });
});
