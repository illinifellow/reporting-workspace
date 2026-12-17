/**
 * @jest-environment node
 */
/**
 * The viewer pane's loading sketch: its shape follows the studies the pane will list and the
 * reader's remembered layout, and it stays inert. Breaks if the sketch promises a grid or a study
 * count the viewer will not open with (the viewer would visibly re-split as it lands), draws a
 * series panel a narrow viewer keeps closed, a timeline the viewer does not draw, toolbar buttons the
 * viewer does not show, or if a shape becomes announceable or interactive.
 */
import { renderToStaticMarkup } from "react-dom/server";
import {
  SERIES_SKETCH_COUNT,
  VIEW_TOGGLE_COUNT,
  sketchShapeOf,
  ViewerSketch,
} from "@/modules/ohifext/components/sketch";

describe("viewer sketch", () => {
  it("draws one study block per study and the remembered grid", () => {
    expect(sketchShapeOf({ studies: 3, rows: 2, columns: 2 })).toEqual({
      studies: [SERIES_SKETCH_COUNT, SERIES_SKETCH_COUNT, SERIES_SKETCH_COUNT],
      rows: 2,
      columns: 2,
      viewports: 4,
    });
  });

  it("reads missing or broken counts as one", () => {
    expect(sketchShapeOf({ studies: 0, rows: 0, columns: Number.NaN })).toEqual(
      { studies: [SERIES_SKETCH_COUNT], rows: 1, columns: 1, viewports: 1 },
    );
  });

  it("renders the shape inert and marks the reveal", () => {
    const loading = renderToStaticMarkup(
      <ViewerSketch studies={2} rows={1} columns={2} revealed={false} />,
    );
    expect(loading).toContain('aria-hidden="true"');
    expect(loading).not.toContain("data-revealed");
    expect(loading).toContain("--sketchRows:1;--sketchColumns:2");
    expect(loading.match(/class="[^"]*\bviewport\b/g)).toHaveLength(2);
    expect(loading.match(/class="[^"]*\bstudy\b/g)).toHaveLength(2);
    expect(loading).not.toMatch(/title=|<button|<a /);
    const revealed = renderToStaticMarkup(
      <ViewerSketch studies={1} rows={1} columns={1} revealed={true} />,
    );
    expect(revealed).toContain('data-revealed=""');
  });

  it("draws no series panel while a narrow viewer keeps it closed", () => {
    const narrow = renderToStaticMarkup(
      <ViewerSketch
        studies={2}
        rows={1}
        columns={1}
        revealed={false}
        panelClosed={true}
      />,
    );
    expect(narrow).toContain('data-panel-closed=""');
    expect(narrow.match(/class="[^"]*\bstudy\b/g)).toBeNull();
  });

  it("draws the timeline only for two or more studies", () => {
    const render = (studies: number) =>
      renderToStaticMarkup(
        <ViewerSketch
          studies={studies}
          rows={1}
          columns={1}
          revealed={false}
        />,
      );
    expect(render(2)).toContain('data-timeline=""');
    expect(render(1)).not.toContain("data-timeline");
  });

  it("adds the view toggles to the toolbar only while a prior can be compared", () => {
    const squares = (comparable: boolean) =>
      renderToStaticMarkup(
        <ViewerSketch
          studies={2}
          rows={1}
          columns={1}
          revealed={false}
          comparable={comparable}
        />,
      ).match(/data-skeleton="square"/g)?.length ?? 0;
    expect(squares(true) - squares(false)).toBe(VIEW_TOGGLE_COUNT);
  });
});
