/**
 * Userpic: the letters until a likeness is asked for, a new face for a new seed, a new disc for a
 * new tint (cycling), the accent disc by default and the caller's class kept. Breaks when a
 * "draw another" request changes nothing on screen, or when existing marks repaint by default.
 */
import { render, screen, waitFor } from "@testing-library/react";
import Userpic from "@/components/userpic";
import Likeness from "@/components/userpic/likeness";
import styles from "@/components/userpic/index.module.scss";

describe("Userpic", () => {
  it("shows the letters until the likeness is asked for", async () => {
    const { rerender } = render(
      <Userpic letters={"AB"} seed={"person"} likeness={Likeness} />,
    );
    expect(screen.getByText("AB")).toBeInTheDocument();
    rerender(
      <Userpic
        letters={"AB"}
        seed={"person"}
        showLikeness
        likeness={Likeness}
      />,
    );
    expect(screen.queryByText("AB")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(document.querySelector("img")).toBeInTheDocument(),
    );
  });

  it("draws another face for another seed", async () => {
    const { container, rerender } = render(
      <Userpic
        letters={"AB"}
        seed={"person"}
        showLikeness
        likeness={Likeness}
      />,
    );
    await waitFor(() =>
      expect(container.querySelector("img")).toBeInTheDocument(),
    );
    const first = container.querySelector("img")?.getAttribute("src");
    expect(first).toBeTruthy();
    rerender(
      <Userpic
        letters={"AB"}
        seed={"person#1"}
        showLikeness
        likeness={Likeness}
      />,
    );
    expect(container.querySelector("img")?.getAttribute("src")).not.toBe(first);
  });

  it("keeps the accent disc when no tint is given", () => {
    render(<Userpic letters={"AB"} seed={"person"} likeness={Likeness} />);
    expect(screen.getByText("AB").className).toBe(styles.userpic);
  });

  it("gives consecutive tints different discs and cycles after the sixth", () => {
    const { rerender } = render(
      <Userpic letters={"AB"} seed={"person"} tint={1} likeness={Likeness} />,
    );
    const first = screen.getByText("AB").className;
    rerender(
      <Userpic letters={"AB"} seed={"person"} tint={2} likeness={Likeness} />,
    );
    expect(screen.getByText("AB").className).not.toBe(first);
    expect(first).not.toBe(styles.userpic);
    rerender(
      <Userpic letters={"AB"} seed={"person"} tint={7} likeness={Likeness} />,
    );
    expect(screen.getByText("AB").className).toBe(first);
  });

  it("keeps the caller's class beside its own", () => {
    render(
      <Userpic
        letters={"AB"}
        seed={"person"}
        tint={3}
        likeness={Likeness}
        className={"placed"}
      />,
    );
    expect(screen.getByText("AB")).toHaveClass("placed", styles.userpic);
  });
});
