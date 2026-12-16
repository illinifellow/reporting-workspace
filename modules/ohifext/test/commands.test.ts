/**
 * The viewer commands with arguments, as voice, the palette and a chord run them: a slice by
 * number, a series by plane and weighting, a named layout, a window preset, comparing with a prior,
 * the level labels.
 * Breaks if a command acts on a slice, series or prior the viewer does not have instead of refusing
 * with its reason, if the planner is offered a target that does not exist, or if a command puts a
 * different action than the bridge carries out.
 */
import { findCommand } from "@/modules/command/catalog";
import type { CommandContext } from "@/modules/command/types";
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import type { ViewerSeries } from "@/modules/ohifext/handle";
import type { ViewerStudy } from "@/modules/ohifext/reducer";
import type { ViewerFacts } from "@/modules/ohifext/selectors";

const series = (
  description: string,
  plane: ViewerSeries["plane"],
  seriesNumber: number,
): ViewerSeries => ({
  studyInstanceUid: "1.1",
  seriesInstanceUid: `1.1.${seriesNumber}`,
  displaySetInstanceUid: `ds-${seriesNumber}`,
  description,
  seriesNumber,
  modality: "MR",
  imageCount: 20,
  plane,
});

const prior = (uid: string, studyDate: string): ViewerStudy => ({
  studyInstanceUid: uid,
  accession: uid,
  studyDate,
  description: "MR LUMBAR SPINE",
  role: "prior",
});

const FACTS: ViewerFacts = {
  imageCount: 20,
  series: [series("Sag T2", "sagittal", 2), series("Ax T2", "axial", 4)],
  priors: [prior("2.1", "2026-03-11"), prior("2.2", "2025-01-20")],
  multiviewer: false,
};

const context = (viewer: Partial<ViewerFacts> = {}) =>
  ({
    openCaseId: "case",
    viewerReady: true,
    viewer: { ...FACTS, ...viewer },
  }) as CommandContext;

/** A command of the catalogue, which must exist. */
const command = (id: string) => {
  const found = findCommand(id);
  if (!found) throw new Error(`no command ${id}`);
  return found;
};

describe("viewer commands with arguments", () => {
  it("go to a slice by its 1-based number, and refuse one past the series", () => {
    const goTo = command("viewer.goToSlice");
    expect(goTo.when?.(context(), { slice: 12 })).toBeNull();
    expect(goTo.when?.(context(), { slice: 21 })).toBe("noSuchSlice");
    expect(goTo.run({ slice: 12 }, context())).toMatchObject({
      type: "viewer/RUN",
      payload: { action: { kind: "goToSlice", imageIndex: 11 } },
    });
    expect(goTo.args?.safeParse({ slice: 0 }).success).toBe(false);
    expect(goTo.planArgs?.(context({ imageCount: 0 }))).toBeNull();
  });

  it("apply a window preset from the config to the active viewport, and refuse an unknown one", () => {
    const preset = command("viewer.windowPreset");
    const { id, window, level } = OHIFEXT_CONFIG.windowPresets.MR[0];
    expect(preset.when?.(context(), { preset: id })).toBeNull();
    expect(preset.run({ preset: id }, context())).toMatchObject({
      type: "viewer/RUN",
      payload: { action: { kind: "windowLevel", window, level } },
    });
    expect(preset.args?.safeParse({ preset: "none" }).success).toBe(false);
  });

  it("show a series of the study on screen by plane and weighting", () => {
    const show = command("viewer.showSeries");
    expect(
      show.when?.(context(), { plane: "axial", weighting: "T2" }),
    ).toBeNull();
    expect(show.when?.(context(), { weighting: "STIR" })).toBe("noSuchSeries");
    expect(
      show.run({ plane: "axial", weighting: "T2" }, context()),
    ).toMatchObject({
      payload: {
        action: { kind: "showSeries", displaySetInstanceUid: "ds-4" },
      },
    });
    expect(show.args?.safeParse({}).success).toBe(false);
  });

  it("offer the planner only the planes and weightings the study has", () => {
    const schema = command("viewer.showSeries").planArgs?.(context());
    expect(schema?.safeParse({ plane: "axial", weighting: "T2" }).success).toBe(
      true,
    );
    expect(schema?.safeParse({ plane: "coronal" }).success).toBe(false);
    expect(schema?.safeParse({ weighting: "T1" }).success).toBe(false);
    expect(
      command("viewer.showSeries").planArgs?.(context({ series: [] })),
    ).toBeNull();
  });

  it("set a named layout as rows by columns", () => {
    const layout = command("viewer.setLayout");
    expect(layout.run({ layout: "2x1" }, context())).toMatchObject({
      payload: { action: { kind: "layout", rows: 2, columns: 1 } },
    });
    expect(layout.args?.safeParse({ layout: "9x9" }).success).toBe(false);
  });

  it("compare with a chosen prior or the default one, and refuse a prior the case lacks", () => {
    const compare = command("viewer.compare");
    expect(compare.when?.(context(), { prior: "2.2" })).toBeNull();
    expect(compare.when?.(context(), undefined)).toBeNull();
    expect(compare.when?.(context(), { prior: "9.9" })).toBe("noSuchPrior");
    expect(compare.when?.(context({ priors: [] }), undefined)).toBe("noPrior");
    expect(compare.run({ prior: "2.2" }, context())).toMatchObject({
      type: "viewer/COMPARE_REQUESTED",
      payload: { on: true, priorUid: "2.2" },
    });
    expect(compare.run(undefined, context())).toMatchObject({
      payload: { on: true, priorUid: null },
    });
    expect(compare.planArgs?.(context({ priors: [] }))).toBeNull();
    expect(
      compare.planArgs?.(context())?.safeParse({ prior: "9.9" }).success,
    ).toBe(false);
  });

  it("focus the prior's own pane when each study has a viewer", () => {
    expect(
      command("viewer.compare").run(
        { prior: "2.2" },
        context({ multiviewer: true }),
      ),
    ).toMatchObject({
      type: "workstation/FOCUS_PANE",
      payload: "viewer-prior-2",
    });
  });

  it("stop comparing, and show or hide the level labels whatever their state", () => {
    expect(
      command("viewer.compare.stop").run(undefined, context()),
    ).toMatchObject({
      payload: { on: false },
    });
    expect(
      command("viewer.levels.show").run(undefined, context()),
    ).toMatchObject({
      type: "viewer/SET_LEVELS_VISIBLE",
      payload: true,
    });
    expect(
      command("viewer.levels.hide").run(undefined, context()),
    ).toMatchObject({
      payload: false,
    });
  });
});
