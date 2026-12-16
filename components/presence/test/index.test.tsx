/**
 * @file Presence: an element stays mounted while its exit motion plays and leaves once it ends.
 * Breaks when a closed overlay vanishes before its fade, never unmounts, or loses its reopen.
 */
import { act, render, screen } from "@testing-library/react";
import { usePresence } from "@/components/presence";

/** A box shown through the hook. */
const Box = ({ open }: { open: boolean }) => {
  const presence = usePresence<HTMLDivElement>(open);
  return presence.mounted ? (
    <div ref={presence.ref} data-testid={"box"} {...presence.exitProps} />
  ) : null;
};

/** Gives every element one running animation whose end the test controls. */
const stubAnimations = () => {
  let finish = () => {};
  const finished = new Promise<void>((resolve) => (finish = resolve));
  Object.defineProperty(HTMLElement.prototype, "getAnimations", {
    configurable: true,
    value: () => [
      { finished, effect: { getComputedTiming: () => ({ iterations: 1 }) } },
    ],
  });
  return () => act(async () => finish());
};

afterEach(() => {
  delete (HTMLElement.prototype as { getAnimations?: unknown }).getAnimations;
});

describe("usePresence", () => {
  it("keeps a closed element, marked leaving, until its animation ends", async () => {
    const end = stubAnimations();
    const { rerender } = render(<Box open />);
    expect(screen.getByTestId("box")).not.toHaveAttribute("data-exiting");
    rerender(<Box open={false} />);
    expect(screen.getByTestId("box")).toHaveAttribute("data-exiting");
    await end();
    expect(screen.queryByTestId("box")).toBeNull();
  });

  it("unmounts at once when the element runs no exit motion", async () => {
    const { rerender } = render(<Box open />);
    rerender(<Box open={false} />);
    await act(async () => {});
    expect(screen.queryByTestId("box")).toBeNull();
  });

  it("keeps the element and drops the mark when reopened while leaving", async () => {
    const end = stubAnimations();
    const { rerender } = render(<Box open />);
    rerender(<Box open={false} />);
    rerender(<Box open />);
    await end();
    expect(screen.getByTestId("box")).not.toHaveAttribute("data-exiting");
  });

  it("mounts when it opens", () => {
    const { rerender } = render(<Box open={false} />);
    expect(screen.queryByTestId("box")).toBeNull();
    rerender(<Box open />);
    expect(screen.getByTestId("box")).toBeInTheDocument();
  });
});
