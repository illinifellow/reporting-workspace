/**
 * @file components/settingRow: the row that states a setting and explains it.
 *
 * Pins two promises that are invisible when broken. The explanation is one string rendered as
 * HTML, so a link stays inside its sentence in the strings file; a row printing the tags as text
 * would look wrong yet pass every test that only asks for the words. The control is described by
 * the explanation through its id, so a screen reader announces what a sighted reader sees. An
 * empty description draws no element, so the row keeps the height of its neighbours.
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
      <SettingRow label={"Pin active task"} description={"Stays first."}>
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

describe("SettingRow list extras", () => {
  /** Pins the changed-value mark and the actions column; fails when either is lost. */
  it("draws the changed mark and the actions column when given", () => {
    const { container } = render(
      <SettingRow
        label={"Theme"}
        description={""}
        mark={"Changed"}
        actions={<button type={"button"}>{"Reset"}</button>}
      >
        {() => <span>{"Dark"}</span>}
      </SettingRow>,
    );
    expect(screen.getByLabelText("Changed")).toHaveClass("modified");
    expect(container.querySelector(".actions")).toContainElement(
      screen.getByRole("button", { name: "Reset" }),
    );
  });
});
