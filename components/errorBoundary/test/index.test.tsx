/**
 * @file ErrorBoundary: a crash inside the guarded subtree shows the fallback and reports once, the
 * rest of the page stays, and retry renders the subtree again.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { ErrorBoundary } from "@/components/errorBoundary";

let shouldThrow = true;

/** Throws while {@link shouldThrow} holds. */
const Fragile = () => {
  if (shouldThrow) throw new Error("broken");
  return <p>{"recovered"}</p>;
};

/** A sibling that must survive the crash. */
const Sibling = () => {
  const [count] = useState(1);
  return <p>{`sibling ${count}`}</p>;
};

describe("ErrorBoundary", () => {
  beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  /** Without the boundary one bad render blanks the whole page. */
  it("shows the fallback, keeps the siblings and retries", () => {
    const onError = jest.fn();
    render(
      <>
        <Sibling />
        <ErrorBoundary
          onError={onError}
          fallback={(retry) => <button onClick={retry}>{"retry"}</button>}
        >
          <Fragile />
        </ErrorBoundary>
      </>,
    );
    expect(screen.getByText("sibling 1")).toBeInTheDocument();
    expect(onError).toHaveBeenCalledTimes(1);
    shouldThrow = false;
    fireEvent.click(screen.getByText("retry"));
    expect(screen.getByText("recovered")).toBeInTheDocument();
  });
});
