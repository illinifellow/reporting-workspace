/**
 * The viewer's commands (`viewer.*`): mouse tools, reset, slice and series steps, a slice by number,
 * a series by plane and weighting, layout (next, or a named grid), the one-up view, comparing with a
 * prior, the level labels and "Add key image".
 *
 * Each is a descriptor of the command registry, so the toolbar buttons, the tier-1 chords
 * (`Shift+<letter>` while a viewer has the focus), the leader map, the palette and voice run the
 * same handler: a `viewer/RUN` the OHIF bridge carries out on the viewer of the last focus, or a
 * key image request the report answers. Continuous gestures (wheel scrolling, dragging the window)
 * stay OHIF's own; the slice and window commands are their discrete twins.
 */
import {
  LuColumns2,
  LuEye,
  LuEyeOff,
  LuGalleryVertical,
  LuHash,
  LuSquareX,
  LuChevronDown,
  LuChevronUp,
  LuChevronsDown,
  LuChevronsUp,
  LuContrast,
  LuImagePlus,
  LuLayers,
  LuLayoutGrid,
  LuMaximize2,
  LuMove,
  LuRotateCcw,
  LuRuler,
  LuTags,
  LuTriangleRight,
  LuZoomIn,
} from "react-icons/lu";
import type {
  CommandContext,
  CommandDescriptor,
  CommandIcon,
} from "@/modules/command/types";
import { keyImageActions } from "@/modules/keyimage/reducer";
import { uuidv7 } from "@/modules/keyimage/uuid";
import { z } from "zod";
import type { ViewerAction, ViewerTool } from "@/modules/ohifext/handle";
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import { findSeries, namesWeighting } from "@/modules/ohifext/hanging";
import { viewerActions } from "@/modules/ohifext/reducer";
import { SETTINGS_CONFIG } from "@/modules/settings/config";
import {
  MAX_PRIOR_VIEWER_PANES,
  priorViewerPaneId,
} from "@/modules/workstation/panes";
import { workstationActions } from "@/modules/workstation/reducer";

/**
 * Availability shared by every viewer command.
 *
 * @param context - Command context.
 * @returns `noCase` without an open case, `noViewer` while no viewer runs, else `null`.
 */
export const viewerBlock = (context: CommandContext): string | null => {
  if (!context.openCaseId) return "noCase";
  if (!context.viewerReady) return "noViewer";
  return null;
};

/**
 * Availability of "Add key image".
 *
 * @param context - Command context.
 * @returns The viewer's block, else the report's (`reportKeyImageBlock`: no caret, signed, still
 *   loading), else `null`.
 */
export const keyImageBlock = (context: CommandContext): string | null =>
  viewerBlock(context) ?? context.reportKeyImageBlock;

/**
 * A command that runs one viewer action.
 *
 * @param id - Command id.
 * @param icon - Glyph.
 * @param action - The action.
 * @returns The descriptor.
 */
const runCommand = (
  id: string,
  icon: CommandIcon,
  action: ViewerAction,
): CommandDescriptor => ({
  id,
  area: "viewer",
  icon,
  pane: "viewer",
  surface: () => "pane.viewer",
  when: viewerBlock,
  run: () => viewerActions.RUN({ action }),
});

/** The mouse tools, in toolbar order, with their command ids and glyphs. */
export const VIEWER_TOOLS: readonly {
  tool: ViewerTool;
  id: string;
  icon: CommandIcon;
}[] = [
  { tool: "stackScroll", id: "viewer.tool.stackScroll", icon: LuLayers },
  { tool: "windowLevel", id: "viewer.tool.windowLevel", icon: LuContrast },
  { tool: "zoom", id: "viewer.tool.zoom", icon: LuZoomIn },
  { tool: "pan", id: "viewer.tool.pan", icon: LuMove },
  { tool: "length", id: "viewer.tool.length", icon: LuRuler },
  { tool: "angle", id: "viewer.tool.angle", icon: LuTriangleRight },
];

/** Command id of "Add key image". */
export const KEY_IMAGE_COMMAND_ID = "viewer.keyImage";

/**
 * Arguments of "Add key image": the viewport whose slice to add (its button over the image names
 * it); absent, the active viewport of the last focused viewer (the chord, the palette, voice).
 */
export const KEY_IMAGE_ARGS = z
  .object({
    viewport: z
      .object({ instanceId: z.string().min(1), viewportId: z.string().min(1) })
      .strict()
      .optional(),
  })
  .strict()
  .optional();

/** Command id of the level labels switch. */
export const LEVELS_COMMAND_ID = "viewer.levels";

/**
 * A zod enum of the given values, or `null` when there are none.
 *
 * @param values - Allowed values.
 * @returns The enum.
 */
const enumOf = (values: readonly string[]) =>
  values.length ? z.enum(values as [string, ...string[]]) : null;

/** Arguments of `viewer.goToSlice`: the slice number as the viewer shows it, from 1. */
const SLICE_ARGS = z.object({ slice: z.number().int().min(1) }).strict();

/** Arguments of `viewer.showSeries`: a plane, a weighting, or both (settings' choices). */
const SERIES_ARGS = z
  .object({
    plane: z.enum(SETTINGS_CONFIG.planes as [string, ...string[]]).optional(),
    weighting: z
      .enum(SETTINGS_CONFIG.weightings as [string, ...string[]])
      .optional(),
  })
  .strict()
  .refine((args) => Boolean(args.plane || args.weighting), {
    message: "name a plane or a weighting",
  });

/** Ids of the viewer layouts (`rows`x`columns`, settings' `layouts`). */
const LAYOUT_IDS = Object.keys(SETTINGS_CONFIG.layouts);

/** Arguments of `viewer.setLayout`. */
const LAYOUT_ARGS = z
  .object({
    layout: z
      .enum(LAYOUT_IDS as [string, ...string[]])
      .describe("Rows x columns of viewports"),
  })
  .strict();

/** Every window preset, by id, across modalities (`config.yaml` `windowPresets`). */
const WINDOW_PRESETS = new Map(
  Object.values(OHIFEXT_CONFIG.windowPresets)
    .flat()
    .map((preset) => [preset.id, preset]),
);

/** Arguments of `viewer.windowPreset`. */
const WINDOW_PRESET_ARGS = z
  .object({
    preset: z
      .enum([...WINDOW_PRESETS.keys()] as [string, ...string[]])
      .describe("Id of a window preset"),
  })
  .strict();

/** Arguments of `viewer.compare`: the prior to compare with; absent, the newest of the region. */
const COMPARE_ARGS = z
  .object({ prior: z.string().min(1).optional() })
  .strict()
  .optional();

/**
 * Availability of `viewer.goToSlice`.
 *
 * @param context - Command context.
 * @param args - `{ slice }`.
 * @returns The viewer's block, else `noSuchSlice` past the shown series' last image, else `null`.
 */
export const sliceBlock = (
  context: CommandContext,
  args: unknown,
): string | null => {
  const blocked = viewerBlock(context);
  if (blocked) return blocked;
  return ((args as { slice?: number })?.slice ?? 0) > context.viewer.imageCount
    ? "noSuchSlice"
    : null;
};

/**
 * Availability of `viewer.showSeries`.
 *
 * @param context - Command context.
 * @param args - `{ plane?, weighting? }`.
 * @returns The viewer's block, else `noSuchSeries` when the shown study has no such series.
 */
export const seriesBlock = (
  context: CommandContext,
  args: unknown,
): string | null =>
  viewerBlock(context) ??
  (findSeries(context.viewer.series, (args ?? {}) as object)
    ? null
    : "noSuchSeries");

/**
 * Availability of `viewer.compare`.
 *
 * @param context - Command context.
 * @param args - `{ prior? }`.
 * @returns The viewer's block, else `noPrior` for a case without priors, `noSuchPrior` for a
 *   prior the case does not have, else `null`.
 */
export const compareBlock = (
  context: CommandContext,
  args: unknown,
): string | null => {
  const blocked = viewerBlock(context);
  if (blocked) return blocked;
  const { priors } = context.viewer;
  if (!priors.length) return "noPrior";
  const prior = (args as { prior?: string } | undefined)?.prior;
  if (!prior) return null;
  const index = priors.findIndex((study) => study.studyInstanceUid === prior);
  if (index < 0) return "noSuchPrior";
  return context.viewer.multiviewer && index >= MAX_PRIOR_VIEWER_PANES
    ? "noSuchPrior"
    : null;
};

/**
 * What `viewer.compare` does: with one viewer, hangs the prior beside the target; with a viewer per
 * study (Multiviewer), focuses the chosen prior's pane.
 *
 * @param args - `{ prior? }`.
 * @param context - Command context.
 * @returns The action.
 */
const runCompare = (args: unknown, context: CommandContext) => {
  const prior = (args as { prior?: string } | undefined)?.prior ?? null;
  const { priors, multiviewer } = context.viewer;
  if (!multiviewer)
    return viewerActions.COMPARE_REQUESTED({ on: true, priorUid: prior });
  const index = prior
    ? priors.findIndex((study) => study.studyInstanceUid === prior)
    : 0;
  return workstationActions.FOCUS_PANE(priorViewerPaneId(index + 1));
};

/** The viewer's commands. */
export const VIEWER_COMMANDS: readonly CommandDescriptor[] = [
  ...VIEWER_TOOLS.map(({ tool, id, icon }) =>
    runCommand(id, icon, { kind: "tool", tool }),
  ),
  runCommand("viewer.reset", LuRotateCcw, { kind: "reset" }),
  runCommand("viewer.nextSlice", LuChevronDown, { kind: "slice", step: 1 }),
  runCommand("viewer.previousSlice", LuChevronUp, { kind: "slice", step: -1 }),
  runCommand("viewer.nextSeries", LuChevronsDown, { kind: "series", step: 1 }),
  runCommand("viewer.previousSeries", LuChevronsUp, {
    kind: "series",
    step: -1,
  }),
  runCommand("viewer.layout", LuLayoutGrid, { kind: "layoutNext" }),
  {
    id: "viewer.goToSlice",
    area: "viewer",
    icon: LuHash,
    pane: "viewer",
    palette: false,
    args: SLICE_ARGS,
    planArgs: ({ viewer }) =>
      viewer.imageCount
        ? z
            .object({ slice: z.number().int().min(1).max(viewer.imageCount) })
            .strict()
        : null,
    surface: () => "pane.viewer",
    when: sliceBlock,
    run: (args) =>
      viewerActions.RUN({
        action: {
          kind: "goToSlice",
          imageIndex: (args as { slice: number }).slice - 1,
        },
      }),
  },
  {
    id: "viewer.showSeries",
    area: "viewer",
    icon: LuGalleryVertical,
    pane: "viewer",
    palette: false,
    args: SERIES_ARGS,
    planArgs: ({ viewer }) => {
      const shown = viewer.series.filter((entry) => entry.imageCount > 0);
      const plane = enumOf(
        SETTINGS_CONFIG.planes.filter((name) =>
          shown.some((entry) => entry.plane === name),
        ),
      );
      const weighting = enumOf(
        SETTINGS_CONFIG.weightings.filter((name) =>
          shown.some((entry) => namesWeighting(entry.description, name)),
        ),
      );
      return plane || weighting
        ? z
            .object({
              ...(plane ? { plane: plane.optional() } : {}),
              ...(weighting ? { weighting: weighting.optional() } : {}),
            })
            .strict()
        : null;
    },
    surface: () => "pane.viewer",
    when: seriesBlock,
    run: (args, context) => {
      const series = findSeries(context.viewer.series, args as object);
      return series
        ? viewerActions.RUN({
            action: {
              kind: "showSeries",
              displaySetInstanceUid: series.displaySetInstanceUid,
            },
          })
        : null;
    },
  },
  {
    id: "viewer.setLayout",
    area: "viewer",
    icon: LuLayoutGrid,
    pane: "viewer",
    palette: false,
    args: LAYOUT_ARGS,
    surface: () => "pane.viewer",
    when: viewerBlock,
    run: (args) => {
      const { rows, columns } =
        SETTINGS_CONFIG.layouts[(args as { layout: string }).layout];
      return viewerActions.RUN({ action: { kind: "layout", rows, columns } });
    },
  },
  {
    id: "viewer.windowPreset",
    area: "viewer",
    icon: LuContrast,
    pane: "viewer",
    palette: false,
    args: WINDOW_PRESET_ARGS,
    surface: () => "pane.viewer",
    when: viewerBlock,
    run: (args) => {
      const preset = WINDOW_PRESETS.get((args as { preset: string }).preset);
      return preset
        ? viewerActions.RUN({
            action: {
              kind: "windowLevel",
              window: preset.window,
              level: preset.level,
            },
          })
        : null;
    },
  },
  {
    id: "viewer.compare",
    area: "viewer",
    icon: LuColumns2,
    pane: "viewer",
    args: COMPARE_ARGS,
    planArgs: ({ viewer }) => {
      const priors = enumOf(
        viewer.priors.map((study) => study.studyInstanceUid),
      );
      return priors
        ? z
            .object({
              prior: priors
                .describe("StudyInstanceUID of a prior of the open case")
                .optional(),
            })
            .strict()
        : null;
    },
    surface: () => "pane.viewer",
    when: compareBlock,
    run: runCompare,
  },
  {
    id: "viewer.compare.stop",
    area: "viewer",
    icon: LuSquareX,
    pane: "viewer",
    surface: () => "pane.viewer",
    when: viewerBlock,
    run: () => viewerActions.COMPARE_REQUESTED({ on: false, priorUid: null }),
  },
  runCommand("viewer.viewport.maximize", LuMaximize2, { kind: "maximize" }),
  {
    id: LEVELS_COMMAND_ID,
    area: "viewer",
    icon: LuTags,
    pane: "viewer",
    surface: () => "pane.viewer",
    when: viewerBlock,
    run: () => viewerActions.TOGGLE_LEVELS(),
  },
  {
    id: "viewer.levels.show",
    area: "viewer",
    icon: LuEye,
    pane: "viewer",
    surface: () => "pane.viewer",
    when: viewerBlock,
    run: () => viewerActions.SET_LEVELS_VISIBLE(true),
  },
  {
    id: "viewer.levels.hide",
    area: "viewer",
    icon: LuEyeOff,
    pane: "viewer",
    surface: () => "pane.viewer",
    when: viewerBlock,
    run: () => viewerActions.SET_LEVELS_VISIBLE(false),
  },
  {
    id: KEY_IMAGE_COMMAND_ID,
    area: "viewer",
    icon: LuImagePlus,
    pane: "viewer",
    surface: () => "pane.report",
    args: KEY_IMAGE_ARGS,
    // Voice and the palette name no viewport: the active one is captured.
    planArgs: () => z.object({}).strict(),
    when: keyImageBlock,
    run: (args) => {
      const viewport = KEY_IMAGE_ARGS.parse(args)?.viewport;
      return keyImageActions.CAPTURE_REQUESTED({
        requestId: uuidv7(),
        target: { kind: "caret" },
        ...(viewport ? { viewport } : {}),
      });
    },
  },
];
