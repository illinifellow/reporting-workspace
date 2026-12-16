/**
 * @jest-environment node
 */
/**
 * The viewer pane's loading sketch: its shape follows the studies the pane will list and the
 * reader's remembered layout, and it stays inert. Breaks if the sketch promises a grid or a study
 * count the viewer will not open with (the viewer would visibly re-split as it lands), draws a full
 * series panel where a narrow viewer shows only its strip, or if a shape becomes announceable or
 * interactive.
 */
import { renderToStaticMarkup } from "react-dom/server";
import {
  SERIES_SKETCH_COUNT,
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

  it("marks a closed series panel, so a narrow viewer's sketch draws only the strip", () => {
    const narrow = renderToStaticMarkup(
      <ViewerSketch
        studies={1}
        rows={1}
        columns={1}
        revealed={false}
        panelClosed={true}
      />,
    );
    expect(narrow).toContain('data-panel-closed=""');
    expect(
      renderToStaticMarkup(
        <ViewerSketch studies={1} rows={1} columns={1} revealed={false} />,
      ),
    ).not.toContain("data-panel-closed");
  });
});
