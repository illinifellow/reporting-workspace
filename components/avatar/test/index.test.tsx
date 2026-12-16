/**
 * The shared mark: a person's initials on a disc, or a portrait generated in the page.
 *
 * WHAT IS PINNED HERE IS THAT BOTH FORMS CAN BE ASKED TO CHANGE, and that asking is the
 * consumer's to do. A profile screen offers to draw somebody a new mark; that promise is
 * only kept if a different seed really produces a different portrait and a different
 * ground really produces a different disc. Either one silently ignored would leave a
 * reader pressing a control that does nothing — the failure mode this component is most
 * exposed to, since both inputs are numbers and strings whose effect is invisible to
 * everything but the eye.
 *
 * THE DEFAULT MATTERS AS MUCH AS THE CHANGE. `ground` unset must leave the disc the
 * product ships with, because every account that has never asked for a new mark reads
 * it. A component that always picked from its own palette would repaint every existing
 * user's mark on the deploy that shipped it.
 *
 * AND IT KNOWS NOTHING ELSE. Whether a number counts redraws, roles or anything else is
 * the consumer's business; the mark takes a seed and a ground and holds no notion of who
 * is signed in.
 */

import { render, screen, waitFor } from "@testing-library/react";
import Avatar from "@/components/avatar";
import Portrait from "@/components/avatar/portrait";
import styles from "@/components/avatar/index.module.scss";

/** The avatar's initials, portrait switch, default disc and caller class. */
describe("Avatar", () => {
  /**
   * Pins initials first and the portrait only once `drawn` is set; fails when the portrait shows
   * early or the initials stay.
   */
  it("shows the initials it is given until it is told to draw a portrait", async () => {
    const { rerender } = render(
      <Avatar initials={"AB"} seed={"person"} portrait={Portrait} />,
    );
    expect(screen.getByText("AB")).toBeInTheDocument();
    rerender(
      <Avatar
        initials={"AB"}
        seed={"person"}
        drawn={true}
        portrait={Portrait}
      />,
    );
    expect(screen.queryByText("AB")).not.toBeInTheDocument();
    // A consumer may hand in a lazily loaded portrait, so the image is awaited.
    await waitFor(() =>
      expect(document.querySelector("img")).toBeInTheDocument(),
    );
  });

  /**
   * A new seed is the whole mechanism behind "draw me another portrait": the picture is
   * generated from it, so a component that memoized past it would answer every request
   * with the face already on screen.
   */
  it("draws a different portrait for a different seed", async () => {
    const { container, rerender } = render(
      <Avatar
        initials={"AB"}
        seed={"person"}
        drawn={true}
        portrait={Portrait}
      />,
    );
    await waitFor(() =>
      expect(container.querySelector("img")).toBeInTheDocument(),
    );
    const first = container.querySelector("img")?.getAttribute("src");
    expect(first).toBeTruthy();
    rerender(
      <Avatar
        initials={"AB"}
        seed={"person#1"}
        drawn={true}
        portrait={Portrait}
      />,
    );
    expect(container.querySelector("img")?.getAttribute("src")).not.toBe(first);
  });

  /**
   * Pins the bare `avatar` class without a ground; fails when a ground class is added by default.
   */
  it("leaves the disc the product ships with when no ground is asked for", () => {
    render(<Avatar initials={"AB"} seed={"person"} portrait={Portrait} />);
    expect(screen.getByText("AB").className).toBe(styles.avatar);
  });

  /**
   * The grounds are the initials form's answer to a new-mark request. Two consecutive
   * numbers must not land on the same disc, or half the presses would appear to do
   * nothing; and a number past the end of the palette must cycle rather than fall off
   * it, since nothing caps how often somebody presses.
   */
  it("sets the initials on a different ground for each number, cycling past the last", () => {
    const { rerender } = render(
      <Avatar initials={"AB"} seed={"person"} ground={1} portrait={Portrait} />,
    );
    const first = screen.getByText("AB").className;
    rerender(
      <Avatar initials={"AB"} seed={"person"} ground={2} portrait={Portrait} />,
    );
    const second = screen.getByText("AB").className;
    expect(second).not.toBe(first);
    expect(first).not.toBe(styles.avatar);
    rerender(
      <Avatar initials={"AB"} seed={"person"} ground={7} portrait={Portrait} />,
    );
    expect(screen.getByText("AB").className).toBe(first);
  });

  /**
   * Pins that a caller's `className` joins the avatar's own; fails when either class is dropped.
   */
  it("wears the caller's class alongside its own construction", () => {
    render(
      <Avatar
        initials={"AB"}
        seed={"person"}
        ground={3}
        portrait={Portrait}
        className={"consumerPlace"}
      />,
    );
    const mark = screen.getByText("AB");
    expect(mark).toHaveClass("consumerPlace");
    expect(mark).toHaveClass(styles.avatar);
  });
});
