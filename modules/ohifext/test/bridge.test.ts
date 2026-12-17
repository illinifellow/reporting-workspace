/**
 * The platform side of the OHIF bridge: viewer events become `viewer/*` actions, the slice keeps
 * the active viewer and its image, the panes a case opens follow Multiviewer, and the viewer
 * commands are available only when they can act. Breaks if an image event of an inactive viewport
 * overwrites the active one's image, a stopped viewer stays active, a prior pane opens with
 * Multiviewer off, "Add key image" runs without a caret in the report, or its button over a
 * viewport captures another viewport than the pressed one.
 */
import { commandActions } from "@/modules/command/reducer";
import type { CommandContext } from "@/modules/command/types";
import {
  keyImageBlock,
  viewerBlock,
  VIEWER_COMMANDS,
} from "@/modules/ohifext/commands";
import {
  gridOfPane,
  studiesOfPane,
  viewerPanesOf,
} from "@/modules/ohifext/panes";
import {
  VIEWER_INITIAL_STATE,
  viewerActions,
  viewerSlice,
  type ViewerStudy,
} from "@/modules/ohifext/reducer";
import { actionOfEvent, studiesOfCase } from "@/modules/ohifext/sagas";
import { SETTINGS_CONFIG } from "@/modules/settings/config";

const STUDIES: ViewerStudy[] = [
  {
    studyInstanceUid: "1.1",
    accession: "ACC1",
    studyDate: "2026-12-16",
    description: "MR L-spine",
    role: "target",
  },
  {
    studyInstanceUid: "1.2",
    accession: "ACC2",
    studyDate: "2024-03-12",
    description: "MR L-spine",
    role: "prior",
  },
  {
    studyInstanceUid: "1.3",
    accession: "ACC3",
    studyDate: "2022-01-05",
    description: "MR L-spine",
    role: "prior",
  },
];

const reduce = (...actions: Parameters<typeof viewerSlice.reducer>[1][]) =>
  actions.reduce(viewerSlice.reducer, VIEWER_INITIAL_STATE);

describe("actionOfEvent", () => {
  it("maps each viewer event to its action", () => {
    expect(
      actionOfEvent("viewer", { kind: "viewportActivated", viewportId: "vp" }),
    ).toEqual(
      viewerActions.VIEWPORT_ACTIVATED({
        instanceId: "viewer",
        viewportId: "vp",
      }),
    );
    expect(
      actionOfEvent("viewer", {
        kind: "error",
        code: "IMAGE_LOAD_FAILED",
        debug: "x",
      }),
    ).toEqual(
      viewerActions.ERROR({
        instanceId: "viewer",
        code: "IMAGE_LOAD_FAILED",
        debug: "x",
      }),
    );
  });

  it("asks Add key image for the viewport whose button was pressed", () => {
    expect(
      actionOfEvent("viewer", { kind: "keyImageRequested", viewportId: "vp2" }),
    ).toEqual(
      commandActions.INVOKE({
        id: "viewer.keyImage",
        source: "pointer",
        args: { viewport: { instanceId: "viewer", viewportId: "vp2" } },
      }),
    );
  });
});

describe("viewer slice", () => {
  it("keeps the image of the active viewport only", () => {
    const state = reduce(
      viewerActions.INSTANCE_STARTED({ instanceId: "viewer" }),
      viewerActions.VIEWPORT_ACTIVATED({
        instanceId: "viewer",
        viewportId: "a",
      }),
      viewerActions.IMAGE_CHANGED({
        instanceId: "viewer",
        viewportId: "b",
        seriesInstanceUid: "s",
        imageIndex: 3,
        imageCount: 15,
      }),
    );
    expect(state.data.instances.viewer.image).toBeNull();
    const next = viewerSlice.reducer(
      state,
      viewerActions.IMAGE_CHANGED({
        instanceId: "viewer",
        viewportId: "a",
        seriesInstanceUid: "s",
        imageIndex: 6,
        imageCount: 15,
      }),
    );
    expect(next.data.instances.viewer.image?.imageIndex).toBe(6);
  });

  it("hands the active role to a running viewer when the active one stops", () => {
    const state = reduce(
      viewerActions.INSTANCE_STARTED({ instanceId: "viewer" }),
      viewerActions.INSTANCE_STARTED({ instanceId: "viewer-prior-1" }),
      viewerActions.INSTANCE_FOCUSED({ instanceId: "viewer-prior-1" }),
      viewerActions.INSTANCE_STOPPED({ instanceId: "viewer-prior-1" }),
    );
    expect(state.data.activeInstanceId).toBe("viewer");
    expect(
      viewerSlice.reducer(
        state,
        viewerActions.INSTANCE_STOPPED({ instanceId: "viewer" }),
      ).data.activeInstanceId,
    ).toBeNull();
  });

  it("ignores a late answer for a case no longer open", () => {
    const state = reduce(
      viewerActions.GET_CASE({ caseId: "b" }),
      viewerActions.GET_CASE_SUCCESS({
        caseId: "a",
        studies: STUDIES,
        levelMaps: [],
      }),
    );
    expect(state.data.studies).toEqual([]);
    expect(state.requests.case).toBe("pending");
  });
});

describe("studiesOfCase", () => {
  it("lists the target first, then the priors in the case's order", () => {
    const study = {
      studyInstanceUid: "1.1",
      accession: "A1",
      studyDate: "2026-12-16",
      description: "d",
    };
    expect(
      studiesOfCase({
        target: study,
        priors: [{ ...study, studyInstanceUid: "1.2" }],
      }).map((entry) => [entry.studyInstanceUid, entry.role]),
    ).toEqual([
      ["1.1", "target"],
      ["1.2", "prior"],
    ]);
  });
});

describe("viewer panes", () => {
  it("opens one viewer with every study when Multiviewer is off", () => {
    expect(viewerPanesOf(STUDIES, false)).toEqual(["viewer"]);
    expect(studiesOfPane("viewer", STUDIES, false)).toEqual([
      "1.1",
      "1.2",
      "1.3",
    ]);
    expect(studiesOfPane("viewer-prior-1", STUDIES, false)).toEqual([]);
  });

  it("opens a pane per study when Multiviewer is on", () => {
    expect(viewerPanesOf(STUDIES, true)).toEqual([
      "viewer",
      "viewer-prior-1",
      "viewer-prior-2",
    ]);
    expect(studiesOfPane("viewer", STUDIES, true)).toEqual(["1.1"]);
    expect(studiesOfPane("viewer-prior-2", STUDIES, true)).toEqual(["1.3"]);
    expect(studiesOfPane("viewer-prior-3", STUDIES, true)).toEqual([]);
  });

  it("gives prior panes the prior layout unless one layout is used everywhere", () => {
    const preferences = {
      ...SETTINGS_CONFIG.defaults.viewer,
      targetLayout: "1x2",
      priorLayout: "1x1",
      useLayoutEverywhere: false,
    };
    expect(gridOfPane("viewer", preferences)).toEqual({ rows: 1, columns: 2 });
    expect(gridOfPane("viewer-prior-1", preferences)).toEqual({
      rows: 1,
      columns: 1,
    });
    expect(
      gridOfPane("viewer-prior-1", {
        ...preferences,
        useLayoutEverywhere: true,
      }),
    ).toEqual({ rows: 1, columns: 2 });
  });
});

describe("viewer commands", () => {
  const context = (overrides: Partial<CommandContext>) =>
    ({
      openCaseId: "case",
      viewerReady: true,
      reportKeyImageBlock: null,
      ...overrides,
    }) as CommandContext;

  it("need an open case and a running viewer", () => {
    expect(viewerBlock(context({ openCaseId: null }))).toBe("noCase");
    expect(viewerBlock(context({ viewerReady: false }))).toBe("noViewer");
    expect(viewerBlock(context({}))).toBeNull();
  });

  it("let Add key image run only when the report takes it", () => {
    expect(
      keyImageBlock(context({ reportKeyImageBlock: "placeCaretFirst" })),
    ).toBe("placeCaretFirst");
    expect(keyImageBlock(context({ viewerReady: false }))).toBe("noViewer");
    expect(keyImageBlock(context({}))).toBeNull();
  });

  it("ask for a capture at the caret", () => {
    const command = VIEWER_COMMANDS.find(
      (entry) => entry.id === "viewer.keyImage",
    );
    const action = command?.run(undefined, context({})) as {
      type: string;
      payload: { requestId: string; target: unknown };
    };
    expect(action.type).toBe("keyImage/CAPTURE_REQUESTED");
    expect(action.payload.target).toEqual({ kind: "caret" });
    expect(action.payload.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("capture the named viewport, else leave the choice to the active one", () => {
    const command = VIEWER_COMMANDS.find(
      (entry) => entry.id === "viewer.keyImage",
    );
    const viewport = { instanceId: "viewer", viewportId: "vp2" };
    const named = command?.run({ viewport }, context({})) as {
      type: string;
      payload: { viewport?: unknown };
    };
    expect(named.payload.viewport).toEqual(viewport);
    const active = command?.run(undefined, context({})) as {
      type: string;
      payload: { viewport?: unknown };
    };
    expect(active.payload).not.toHaveProperty("viewport");
    expect(
      command?.args?.safeParse({ viewport: { instanceId: "" } }).success,
    ).toBe(false);
  });
});
