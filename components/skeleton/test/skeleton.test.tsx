/**
 * @jest-environment node
 */
/**
 * Skeleton primitives: inert stand-ins (hidden from assistive technology, no title, no link or
 * button), shaped by props. Breaks if a skeleton becomes announceable or interactive.
 */
import { renderToStaticMarkup } from "react-dom/server";
import {
  Skeleton,
  SkeletonButton,
  SkeletonGrid,
  SkeletonStrip,
  SkeletonText,
} from "@/components/skeleton";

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

describe("skeleton parts", () => {
  it("draws a button plate holding its label unseen, with no button inside", () => {
    const markup = renderToStaticMarkup(
      <SkeletonButton word={"Restore"} glyph size={"small"} />,
    );
    expect(markup).toContain(">Restore<");
    expect(markup).toContain('data-size="small"');
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).not.toMatch(/title=|<button|<a /);
  });

  it("draws a pane header strip with a title bar and the requested icon buttons", () => {
    const markup = renderToStaticMarkup(
      <SkeletonStrip title={"6rem"} tools={2} />,
    );
    expect(markup).toContain("--skeletonWidth:6rem");
    expect(markup.match(/data-skeleton="square"/g)).toHaveLength(2);
  });

  it("draws a run of text with its words kept for width and hidden from assistive technology", () => {
    const markup = renderToStaticMarkup(
      <SkeletonText>{"Latest"}</SkeletonText>,
    );
    expect(markup).toContain(">Latest<");
    expect(markup).toContain('data-skeleton="text"');
    expect(markup).toContain('aria-hidden="true"');
  });
});
