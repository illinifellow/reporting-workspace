/**
 * @jest-environment node
 */
/**
 * Skeleton primitives: inert stand-ins (hidden from assistive technology, no title, no link or
 * button), shaped by props. Breaks if a skeleton becomes announceable or interactive.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { Skeleton, SkeletonGrid } from "@/components/skeleton";

describe("skeleton", () => {
  it("renders an inert shape with its size as custom properties", () => {
    const markup = renderToStaticMarkup(
      <Skeleton shape={"bar"} width={"40%"} />,
    );
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain("--skeletonWidth:40%");
    expect(markup).not.toMatch(/title=|<button|<a /);
  });

  it("builds a row from a chip and two bars", () => {
    const markup = renderToStaticMarkup(<Skeleton shape={"row"} />);
    expect(markup.match(/<span/g)).toHaveLength(4);
  });

  it("renders a grid of the requested count", () => {
    const markup = renderToStaticMarkup(
      <SkeletonGrid count={3} shape={"plate"} />,
    );
    expect(markup.match(/data-skeleton="plate"/g)).toHaveLength(3);
  });
});
