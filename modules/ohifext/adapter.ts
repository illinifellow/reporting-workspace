/**
 * The adapter: one OHIF instance as a {@link ViewerInstanceHandle}.
 *
 * The only code of the extension that talks to OHIF's services and Cornerstone. It reports the
 * instance's events (series loaded, active viewport, the image a viewport shows, OHIF's error
 * notifications and failed image loads), runs the platform's discrete actions as OHIF commands,
 * fills the grid by a hanging plan, lets a viewport be dragged into the report (`frameDrag.ts`),
 * draws the level labels and an "Add key image" button over each viewport (`levelOverlay.ts`,
 * `keyImageButton.tsx`) and captures key images; it puts the view toggles into OHIF's toolbar
 * (`viewTools.ts`). OHIF's toasts are routed to the platform (`uiNotificationService`'s
 * documented service implementation), so the workspace's status bar speaks for the viewer.
 */
import {
  eventTarget,
  getEnabledElement,
  getEnabledElements,
  StackViewport,
} from "@cornerstonejs/core";
import { buildCaptureMeta } from "@/modules/ohifext/captureMeta";
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";
import {
  encodeWebp,
  renderNaturalFrame,
  CAPTURE_VIEWPORT_ID,
} from "@/modules/ohifext/capture";
import {
  readImageFacts,
  type StackViewportLike,
} from "@/modules/ohifext/cornerstone";
import {
  CaptureError,
  type ViewerAction,
  type ViewerEvent,
  type ViewerInstanceHandle,
  type ViewerSeries,
  type ViewerTool,
} from "@/modules/ohifext/handle";
import { attachFrameDrag } from "@/modules/ohifext/frameDrag";
import { attachKeyImageButton } from "@/modules/ohifext/keyImageButton";
import { addToolbarFold } from "@/modules/ohifext/toolbarFold";
import { labelsOfImage, type LevelMap } from "@/modules/ohifext/levelmap";
import {
  attachLevelOverlay,
  drawLevelLabels,
  type OverlaySource,
} from "@/modules/ohifext/levelOverlay";
import { planeOf } from "@/modules/ohifext/plane";
import {
  addViewTools,
  type ViewToolsServices,
} from "@/modules/ohifext/viewTools";

/** An OHIF service with pub/sub. */
interface Subscribable {
  subscribe: (
    event: string,
    callback: (payload: never) => void,
  ) => { unsubscribe: () => void };
  EVENTS: Record<string, string>;
}

/** An OHIF display set, as far as the adapter reads it. */
interface DisplaySetLike {
  displaySetInstanceUID: string;
  StudyInstanceUID?: string;
  SeriesInstanceUID?: string;
  SeriesDescription?: string;
  SeriesNumber?: number | string;
  Modality?: string;
  numImageFrames?: number;
  images?: unknown[];
  instances?: { ImageOrientationPatient?: number[]; StudyDate?: string }[];
}

/** The OHIF services the adapter uses. */
export interface OhifServices {
  displaySetService: Subscribable & {
    getActiveDisplaySets: () => DisplaySetLike[];
    getDisplaySetsForSeries: (seriesInstanceUid: string) => DisplaySetLike[];
  };
  /** Announces each of OHIF's own hanging protocol runs (`PROTOCOL_CHANGED`). */
  hangingProtocolService: Subscribable;
  panelService: {
    getPanels: (position: "left" | "right") => { id: string }[];
    setPanels: (
      panels: Record<"left" | "right", string[]>,
      options: { leftPanelClosed?: boolean; rightPanelClosed?: boolean },
    ) => void;
  };
  viewportGridService: Subscribable & {
    getState: () => {
      activeViewportId: string | null;
      layout: { numRows: number; numCols: number };
    };
    getActiveViewportId: () => string | null;
    setLayout: (options: unknown) => Promise<void>;
  };
  cornerstoneViewportService: {
    getCornerstoneViewport: (
      viewportId: string,
    ) => StackViewportLike | undefined;
  };
  toolGroupService: {
    getToolGroupForViewport: (viewportId: string) =>
      | {
          addViewport: (id: string, engineId?: string) => void;
          removeViewports: (engineId: string, id?: string) => void;
        }
      | undefined;
  };
  toolbarService: ViewToolsServices["toolbarService"];
  syncGroupService: ViewToolsServices["syncGroupService"];
  uiNotificationService: {
    setServiceImplementation: (implementation: unknown) => void;
  };
  customizationService: {
    getCustomization: (id: string) => unknown;
    setCustomizations: (
      customizations: Record<string, unknown>,
      scope?: string,
    ) => void;
  };
}

/** What the adapter needs of OHIF's managers. */
export interface OhifManagers {
  servicesManager: { services: OhifServices; instanceId?: string };
  commandsManager: { runCommand: (name: string, options?: unknown) => unknown };
}

/** Cornerstone tool names of the toolbar's mouse tools. */
const TOOL_NAMES: Record<ViewerTool, string> = {
  stackScroll: "StackScroll",
  windowLevel: "WindowLevel",
  zoom: "Zoom",
  pan: "Pan",
  length: "Length",
  angle: "Angle",
};

/** Cornerstone events the adapter follows. */
const CS_EVENTS = {
  elementEnabled: "CORNERSTONE_ELEMENT_ENABLED",
  elementDisabled: "CORNERSTONE_ELEMENT_DISABLED",
  stackNewImage: "CORNERSTONE_STACK_NEW_IMAGE",
  imageLoadFailed: "CORNERSTONE_IMAGE_LOAD_FAILED",
  imageRendered: "CORNERSTONE_IMAGE_RENDERED",
};

/** Keys OHIF must leave to the platform (the leader and push-to-talk). */
const PLATFORM_KEYS = new Set(["space"]);

/**
 * A display set as the platform's series.
 *
 * @param displaySet - OHIF display set.
 * @returns The series.
 */
export const toViewerSeries = (displaySet: DisplaySetLike): ViewerSeries => ({
  studyInstanceUid: displaySet.StudyInstanceUID ?? "",
  seriesInstanceUid: displaySet.SeriesInstanceUID ?? "",
  displaySetInstanceUid: displaySet.displaySetInstanceUID,
  description: displaySet.SeriesDescription ?? "",
  seriesNumber: Number(displaySet.SeriesNumber) || 0,
  modality: displaySet.Modality ?? "",
  imageCount: displaySet.numImageFrames ?? displaySet.images?.length ?? 0,
  plane: planeOf(displaySet.instances?.[0]?.ImageOrientationPatient),
});

/**
 * Removes the platform's keys from OHIF's hotkey bindings.
 *
 * @param bindings - OHIF's `ohif.hotkeyBindings` customization.
 * @returns The bindings without the keys the platform owns.
 */
export const withoutPlatformKeys = <TBinding extends { keys?: string[] }>(
  bindings: readonly TBinding[],
): TBinding[] =>
  bindings.filter(
    (binding) => !binding.keys?.some((key) => PLATFORM_KEYS.has(key)),
  );

/**
 * Wraps one OHIF instance.
 *
 * @param managers - The instance's services and commands managers.
 * @returns The handle, and a release to call when the instance's mode exits.
 */
export const createInstanceHandle = ({
  servicesManager,
  commandsManager,
}: OhifManagers): { handle: ViewerInstanceHandle; release: () => void } => {
  // OHIF keys its registries by `<viewer instance id>#<mount number>`; the platform knows the viewer
  // by the id it gave (its pane id).
  const scopedId = servicesManager.instanceId ?? "ohif";
  const instanceId = scopedId.split("#")[0];
  const services = servicesManager.services;
  const enginePrefix = `${scopedId}::`;
  // The viewports this instance listens on, with the release of their listeners and the redraw of
  // their level labels.
  const viewports = new Map<
    string,
    {
      release: () => void;
      redraw: () => void;
      setKeyImageBlocked: (reason: string | null) => void;
    }
  >();
  // Why "Add key image" cannot run now (the platform pushes it); a new viewport's button starts so.
  let keyImageBlocked: string | null = null;
  let levelMaps: Readonly<Record<string, LevelMap>> = {};
  let levelsVisible = true;
  // What every viewport's level labels and every key image read: the maps and the switch.
  const levelSource: OverlaySource = {
    levelMaps: () => levelMaps,
    visible: () => levelsVisible,
  };
  let emit: ((event: ViewerEvent) => void) | null = null;
  // Set once a hanging's layout is in place, cleared by the first image drawn after it: renders of
  // OHIF's own default hanging, which ours replaces, do not count.
  let awaitingPaint = false;
  const bindings = services.customizationService.getCustomization(
    "ohif.hotkeyBindings",
  );
  if (Array.isArray(bindings))
    services.customizationService.setCustomizations(
      { "ohif.hotkeyBindings": { $set: withoutPlatformKeys(bindings) } },
      "global",
    );
  const viewTools = addViewTools(
    services,
    (name, options) => commandsManager.runCommand(name, options),
    () => emit?.({ kind: "compareRequested" }),
  );
  addToolbarFold(services.toolbarService);
  services.uiNotificationService.setServiceImplementation({
    show: ({
      type,
      title,
      message,
    }: {
      type?: string;
      title?: string;
      message?: unknown;
    }) => {
      if (type === "error" || type === "warning")
        emit?.({
          kind: "error",
          code: type === "error" ? "OHIF_ERROR" : "OHIF_WARNING",
          debug: [title, typeof message === "string" ? message : ""]
            .filter(Boolean)
            .join(": "),
        });
      return "";
    },
  });
  const ownsEngine = (renderingEngineId: unknown) =>
    typeof renderingEngineId === "string" &&
    renderingEngineId.startsWith(enginePrefix);
  const viewportOf = (viewportId: string) =>
    services.cornerstoneViewportService.getCornerstoneViewport(viewportId);
  /**
   * The active viewport of this instance's grid as Cornerstone holds it, looked up through its
   * element, so a slice step moves this instance's image whatever other viewer runs on the page.
   *
   * @returns The viewport, or `null` when none is active or enabled.
   */
  const activeCornerstoneViewport = () => {
    const viewportId = services.viewportGridService.getActiveViewportId();
    const element = viewportId ? viewportOf(viewportId)?.element : null;
    return element ? (getEnabledElement(element)?.viewport ?? null) : null;
  };
  const onNewImage = (event: Event) => {
    const detail = (event as CustomEvent).detail as {
      viewportId: string;
      imageId: string;
      imageIdIndex: number;
    };
    const viewport = viewportOf(detail.viewportId);
    emit?.({
      kind: "imageChanged",
      viewportId: detail.viewportId,
      seriesInstanceUid: readImageFacts(detail.imageId).seriesInstanceUid,
      imageIndex: detail.imageIdIndex,
      imageCount: viewport?.getImageIds?.().length ?? 0,
    });
  };
  const onPainted = () => {
    awaitingPaint = false;
    emit?.({ kind: "painted" });
  };
  const onRendered = (event: Event) => {
    if (!awaitingPaint) return;
    const { viewportId } = (event as CustomEvent).detail as {
      viewportId: string;
    };
    // A viewport renders while it is still empty (enable, resize); only a drawn image counts.
    if (viewportOf(viewportId)?.getImageData?.()) onPainted();
  };
  const attach = (viewportId: string, element: HTMLDivElement) => {
    if (viewportId === CAPTURE_VIEWPORT_ID) return;
    // A viewport enabled again under the same id is a new object: the layers bound to the
    // destroyed one are released first, so nothing draws through a viewport that no longer works.
    viewports.get(viewportId)?.release();
    viewports.delete(viewportId);
    const viewport = viewportOf(viewportId);
    if (!viewport) return;
    element.addEventListener(CS_EVENTS.stackNewImage, onNewImage);
    element.addEventListener(CS_EVENTS.imageRendered, onRendered);
    const releaseFrameDrag = attachFrameDrag(viewport, instanceId);
    const levels = attachLevelOverlay(viewport, levelSource);
    const keyImage = attachKeyImageButton(
      element,
      () => emit?.({ kind: "keyImageRequested", viewportId }),
      keyImageBlocked,
    );
    viewports.set(viewportId, {
      release: () => {
        element.removeEventListener(CS_EVENTS.stackNewImage, onNewImage);
        element.removeEventListener(CS_EVENTS.imageRendered, onRendered);
        releaseFrameDrag();
        levels.detach();
        keyImage.detach();
      },
      redraw: levels.redraw,
      setKeyImageBlocked: keyImage.setBlocked,
    });
  };
  const detach = (viewportId: string) => {
    viewports.get(viewportId)?.release();
    viewports.delete(viewportId);
  };
  const onEnabled = (event: Event) => {
    const { viewportId, renderingEngineId, element } = (event as CustomEvent)
      .detail;
    if (ownsEngine(renderingEngineId)) attach(viewportId, element);
  };
  const onDisabled = (event: Event) => {
    const { viewportId, renderingEngineId } = (event as CustomEvent).detail;
    if (ownsEngine(renderingEngineId)) detach(viewportId);
  };
  // Image loads share one page-wide cache: a failure is this instance's when its series is.
  const onLoadFailed = (event: Event) => {
    const detail = (event as CustomEvent).detail as {
      imageId?: string;
      error?: unknown;
    };
    const seriesUid = /\/series\/([\d.]+)/.exec(detail.imageId ?? "")?.[1];
    if (
      !seriesUid ||
      !services.displaySetService.getDisplaySetsForSeries(seriesUid).length
    )
      return;
    emit?.({
      kind: "error",
      code: "IMAGE_LOAD_FAILED",
      debug: `${detail.imageId ?? "an image"}: ${String((detail.error as Error)?.message ?? detail.error ?? "")}`,
    });
  };
  eventTarget.addEventListener(CS_EVENTS.elementEnabled, onEnabled);
  eventTarget.addEventListener(CS_EVENTS.elementDisabled, onDisabled);
  eventTarget.addEventListener(CS_EVENTS.imageLoadFailed, onLoadFailed);
  for (const enabled of getEnabledElements())
    if (ownsEngine(enabled.renderingEngineId))
      attach(enabled.viewportId, enabled.viewport.element as HTMLDivElement);

  const runAction = (action: ViewerAction) => {
    switch (action.kind) {
      case "tool":
        commandsManager.runCommand("setToolActiveToolbar", {
          toolName: TOOL_NAMES[action.tool],
        });
        return;
      case "reset":
        commandsManager.runCommand("resetViewport");
        return;
      case "slice": {
        const viewport = activeCornerstoneViewport();
        // A stack steps at once: Cornerstone's debounced step fires on a timer that outlives the
        // viewport when the layout changes right after (compare, one-up) and throws there.
        if (viewport instanceof StackViewport)
          viewport.scroll(action.step, false);
        else viewport?.scroll(action.step);
        return;
      }
      case "series":
        commandsManager.runCommand("updateViewportDisplaySet", {
          direction: action.step,
          excludeNonImageModalities: true,
        });
        return;
      case "maximize":
        commandsManager.runCommand("toggleOneUp");
        return;
      case "goToSlice":
        commandsManager.runCommand("jumpToImage", {
          imageIndex: action.imageIndex,
        });
        return;
      case "showSeries": {
        const viewportId = services.viewportGridService.getActiveViewportId();
        if (!viewportId) throw new Error("No active viewport");
        commandsManager.runCommand("setDisplaySetsForViewports", {
          viewportsToUpdate: [
            {
              viewportId,
              displaySetInstanceUIDs: [action.displaySetInstanceUid],
            },
          ],
        });
        return;
      }
      case "windowLevel":
        commandsManager.runCommand("setWindowLevel", {
          windowWidth: action.window,
          windowCenter: action.level,
        });
        return;
      case "layout":
        commandsManager.runCommand("setViewportGridLayout", {
          numRows: action.rows,
          numCols: action.columns,
        });
        return;
      case "layoutNext": {
        const grids = action.grids ?? [];
        if (!grids.length) return;
        const { numRows, numCols } =
          services.viewportGridService.getState().layout;
        const current = grids.findIndex(
          (grid) => grid.rows === numRows && grid.columns === numCols,
        );
        const next = grids[(current + 1) % grids.length];
        commandsManager.runCommand("setViewportGridLayout", {
          numRows: next.rows,
          numCols: next.columns,
        });
        return;
      }
    }
  };

  /**
   * Tells the listener which viewport is active and the image it shows now, so the image facts
   * (pane title, slice commands) follow a viewport that became active without scrolling.
   */
  const reportActiveViewport = () => {
    const viewportId = services.viewportGridService.getActiveViewportId();
    if (!viewportId || !emit) return;
    emit({ kind: "viewportActivated", viewportId });
    const viewport = viewportOf(viewportId);
    const imageIds = viewport?.getImageIds?.() ?? [];
    const imageIndex = viewport?.getCurrentImageIdIndex?.() ?? 0;
    if (imageIds[imageIndex])
      emit({
        kind: "imageChanged",
        viewportId,
        seriesInstanceUid: readImageFacts(imageIds[imageIndex])
          .seriesInstanceUid,
        imageIndex,
        imageCount: imageIds.length,
      });
  };

  const handle: ViewerInstanceHandle = {
    instanceId,
    listen: (listener) => {
      emit = listener;
      const subscriptions = [
        services.displaySetService.subscribe(
          services.displaySetService.EVENTS.DISPLAY_SETS_ADDED,
          ({ displaySetsAdded }: { displaySetsAdded: DisplaySetLike[] }) =>
            listener({
              kind: "seriesLoaded",
              series: displaySetsAdded.map(toViewerSeries),
            }),
        ),
        services.hangingProtocolService.subscribe(
          services.hangingProtocolService.EVENTS.PROTOCOL_CHANGED,
          () => listener({ kind: "protocolApplied" }),
        ),
        services.viewportGridService.subscribe(
          services.viewportGridService.EVENTS.ACTIVE_VIEWPORT_ID_CHANGED,
          reportActiveViewport,
        ),
        // A new grid (a hanging, a layout) replaces the viewports under new ids, and OHIF moves the
        // active one without announcing it.
        services.viewportGridService.subscribe(
          services.viewportGridService.EVENTS.GRID_STATE_CHANGED,
          reportActiveViewport,
        ),
      ];
      const loaded = services.displaySetService.getActiveDisplaySets();
      if (loaded.length)
        listener({ kind: "seriesLoaded", series: loaded.map(toViewerSeries) });
      reportActiveViewport();
      return () => {
        subscriptions.forEach((subscription) => subscription.unsubscribe());
        if (emit === listener) emit = null;
      };
    },
    run: runAction,
    setPanelsClosed: ({ series, measurement }) => {
      const { panelService } = services;
      const ids = (position: "left" | "right") =>
        panelService.getPanels(position).map((panel) => panel.id);
      // OHIF takes the open state only with a new panel set; the same panels are set again.
      panelService.setPanels(
        { left: ids("left"), right: ids("right") },
        { leftPanelClosed: series, rightPanelClosed: measurement },
      );
    },
    showComparison: (state) => viewTools.showComparison(state),
    setKeyImageBlocked: (reason) => {
      keyImageBlocked = reason;
      viewports.forEach((viewport) => viewport.setKeyImageBlocked(reason));
    },
    setLevels: (maps, visible) => {
      levelMaps = maps;
      levelsVisible = visible;
      viewports.forEach((viewport) => viewport.redraw());
    },
    hang: (plan) => {
      awaitingPaint = false;
      void services.viewportGridService
        .setLayout({
          numRows: plan.rows,
          numCols: plan.columns,
          isHangingProtocolLayout: true,
          findOrCreateViewport: (position: number) => ({
            displaySetInstanceUIDs: plan.displaySetInstanceUids[position]
              ? [plan.displaySetInstanceUids[position]]
              : [],
            displaySetOptions: [{}],
            viewportOptions: {
              viewportType: "stack",
              toolGroupId: "default",
              allowUnmatchedView: true,
            },
          }),
        })
        .finally(() => {
          awaitingPaint = true;
          // A warm cache can draw the hanging before its layout promise settles.
          if (
            [...viewports.keys()].some((id) => viewportOf(id)?.getImageData?.())
          )
            onPainted();
        });
    },
    capture: async (viewportId, context) => {
      const id =
        viewportId ?? services.viewportGridService.getActiveViewportId();
      const viewport = id ? viewportOf(id) : undefined;
      if (!id || !viewport)
        throw new CaptureError(
          "NO_VIEWPORT",
          `Viewer ${instanceId} has no viewport ${id ?? "active"}`,
        );
      const imageIds = viewport.getImageIds?.() ?? [];
      const index = viewport.getCurrentImageIdIndex?.() ?? 0;
      const imageId = imageIds[index];
      if (!imageId)
        throw new CaptureError("NO_IMAGE", `Viewport ${id} shows no image`);
      // The key image carries the level labels the reader sees, drawn as on screen (the look's
      // tokens read on the viewport on screen); the corner text is not burned in.
      const frame = await renderNaturalFrame(
        viewport,
        services.toolGroupService.getToolGroupForViewport(id) ?? null,
        (context, copy) =>
          drawLevelLabels(context, copy, levelSource, viewport.element, []),
      );
      const blob = await encodeWebp(frame.canvas);
      const facts = readImageFacts(imageId);
      const displaySet = services.displaySetService.getDisplaySetsForSeries(
        facts.seriesInstanceUid,
      )[0];
      return {
        blob,
        width: frame.width,
        height: frame.height,
        meta: buildCaptureMeta({
          studyUid:
            facts.studyInstanceUid || displaySet?.StudyInstanceUID || "",
          seriesUid: facts.seriesInstanceUid,
          sopUid: facts.sopInstanceUid,
          frame: facts.frame,
          imageIndex: index,
          imageCount: imageIds.length,
          seriesDescription:
            facts.seriesDescription || displaySet?.SeriesDescription || "",
          studyDate:
            facts.studyDate || displaySet?.instances?.[0]?.StudyDate || "",
          orientation: facts.orientation,
          position: facts.position,
          stackEnds: [
            readImageFacts(imageIds[0]).position,
            readImageFacts(imageIds[imageIds.length - 1]).position,
          ],
          voiRange: viewport.getProperties?.()?.voiRange,
          zoom: viewport.getZoom?.() ?? 1,
          priorStudyUids: context.priorStudyUids,
          levelLabels: labelsOfImage(
            context.levelMaps,
            facts.seriesInstanceUid,
            facts.studyInstanceUid || displaySet?.StudyInstanceUID || "",
            OHIFEXT_CONFIG.levels.sliceCentreLineToleranceMm,
          ),
        }),
      };
    },
  };
  return {
    handle,
    release: () => {
      emit = null;
      eventTarget.removeEventListener(CS_EVENTS.elementEnabled, onEnabled);
      eventTarget.removeEventListener(CS_EVENTS.elementDisabled, onDisabled);
      eventTarget.removeEventListener(CS_EVENTS.imageLoadFailed, onLoadFailed);
      viewports.forEach((viewport) => viewport.release());
      viewports.clear();
    },
  };
};
