/**
 * FieldLine: the explanation renders as HTML (a link stays a link), describes the control through
 * `aria-describedby`, and is absent when empty. Breaks when markup prints as text, when the
 * control loses its description, or when an empty explanation adds a blank line.
 */
import { render, screen } from "@testing-library/react";
import FieldLine from "@/components/fieldline";
import styles from "@/components/fieldline/index.module.scss";

describe("FieldLine", () => {
  it("renders a link written into the explanation", () => {
    render(
      <FieldLine
        name={"Bionic reading"}
        explanation={
          'Bolds the head of each word. <a href="https://example.test/aid">Read more</a>'
        }
      >
        {() => <button type={"button"}>{"Toggle"}</button>}
      </FieldLine>,
    );
    expect(screen.getByRole("link", { name: "Read more" })).toHaveAttribute(
      "href",
      "https://example.test/aid",
    );
    expect(document.body.textContent).not.toContain("<a");
  });

  it("describes the control by the explanation", () => {
    render(
      <FieldLine name={"Pin active case"} explanation={"Stays first."}>
        {(explanationId) => (
          <button type={"button"} aria-describedby={explanationId}>
            {"Toggle"}
          </button>
        )}
      </FieldLine>,
    );
    const id = screen.getByRole("button").getAttribute("aria-describedby");
    expect(document.getElementById(id as string)).toHaveTextContent(
      "Stays first.",
    );
  });

  it("draws no explanation element for an empty explanation", () => {
    const { container } = render(
      <FieldLine name={"Theme"} explanation={""}>
        {() => <button type={"button"}>{"Toggle"}</button>}
      </FieldLine>,
    );
    expect(container.querySelector(`.${styles.explanation}`)).toBeNull();
  });
});
