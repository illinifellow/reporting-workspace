/**
 * The host of the dock: turns the workstation state into the dock's props.
 *
 * Every pane gets a descriptor while it exists (viewer and report only while a case is open;
 * the welcome screen stands in their place otherwise). A closed pane keeps its descriptor — it
 * stays mounted — but leaves the arrangement (`layoutPanelIds`), so its neighbours take its
 * place; shown again, it comes back where it was. A pane popped out into its own window leaves the
 * arrangement the same way (no strip, no placeholder on screen) and comes back where it was when
 * it returns; its body here is only the placeholder, so its content runs in one window. In a
 * narrow window every pane but the focused one is held
 * folded. A pane marked in the `attention` slice pulses its rail while minified. The arrangement the dock announces is saved; what it reports minified is mirrored for
 * the side bar. Prior viewer panes exist while the page gives them a body and a case is open; one
 * entering the arrangement lands under the viewer pane before it.
 */
import { useCallback, useMemo, type ReactNode } from "react";
import { DockRoot } from "@/modules/dock";
import { findLeafContaining, type DockPlace } from "@/modules/dock/layoutModel";
import type {
  DockPanelDescriptor,
  DockSource,
  DockState,
} from "@/modules/dock/types";
import { selectAttentionMarks } from "@/modules/attention/selectors";
import { selectOpenCaseId } from "@/modules/case/selectors";
import { reportActions } from "@/modules/report/reducer";
import { commandActions } from "@/modules/command/reducer";
import { CommandButton } from "@/modules/command/commandButton";
import { useStrings } from "@/modules/i18n";
import { WORKSTATION_CONFIG } from "@/modules/workstation/config";
import { PoppedPane } from "@/modules/workstation/components/poppedPane";
import { Welcome } from "@/modules/workstation/components/welcome";
import {
  CASE_PANES,
  PANE_IDS,
  paneFamily,
  priorPositionOf,
  priorViewerPaneId,
  type PaneId,
} from "@/modules/workstation/panes";
import { workstationActions } from "@/modules/workstation/reducer";
import {
  selectClosedPanes,
  selectDockCommand,
  selectFocusedPane,
  selectLayoutReset,
  selectNarrow,
  selectPoppedPanes,
  selectFocusHighlight,
  selectPreviewPane,
  selectRailExpanded,
  selectSavedLayout,
  selectScreen,
  selectShellHydrated,
} from "@/modules/workstation/selectors";
import { resolveWorkstationStrings } from "@/modules/workstation/strings";
import styles from "@/modules/workstation/components/workspaceDock/index.module.scss";
import { paneThemeOf, selectPaneThemes } from "@/modules/settings/paneTheme";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** Props of {@link WorkspaceDock}. */
export interface WorkspaceDockProps {
  /**
   * The body of each pane, from the page: every configured pane, plus a prior viewer pane for each
   * prior the open case shows in a viewer of its own.
   */
  contents: Readonly<Partial<Record<PaneId, ReactNode>>>;
  /** A short fact after a pane's name (header and strip), e.g. "6 unread". */
  titleFacts?: Readonly<Partial<Record<PaneId, string>>>;
}

/** Storage identity of the arrangement: one per reader once profiles exist. */
const STORAGE_KEY = "workstation";

/**
 * Where an entering pane lands: a prior viewer under the viewer pane before it (the previous
 * prior's, else the current study's); any other pane at the dock's default place.
 */
const placePane: DockPlace = (panelId, root) => {
  const position = priorPositionOf(panelId as PaneId);
  if (position === null) return undefined;
  const above = findLeafContaining(
    root,
    position > 1 ? priorViewerPaneId(position - 1) : "viewer",
  );
  return above ? { leafId: above.id, position: "bottom" } : undefined;
};

/**
 * @param props - {@link WorkspaceDockProps}.
 * @returns The dock.
 */
export const WorkspaceDock = ({ contents, titleFacts }: WorkspaceDockProps) => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveWorkstationStrings);
  const closed = useAppSelector(selectClosedPanes);
  const popped = useAppSelector(selectPoppedPanes);
  const focused = useAppSelector(selectFocusedPane);
  const narrow = useAppSelector(selectNarrow);
  const screen = useAppSelector(selectScreen);
  const openCaseId = useAppSelector(selectOpenCaseId);
  const layout = useAppSelector(selectSavedLayout);
  const hydrated = useAppSelector(selectShellHydrated);
  const command = useAppSelector(selectDockCommand);
  const reset = useAppSelector(selectLayoutReset);
  const railExpanded = useAppSelector(selectRailExpanded);
  const previewPane = useAppSelector(selectPreviewPane);
  const focusHighlight = useAppSelector(selectFocusHighlight);
  const paneThemes = useAppSelector(selectPaneThemes);
  const attentionMarks = useAppSelector(selectAttentionMarks);
  // The case is being edited in another tab: every pane of the case here is put out of reach,
  // with a way to take the editing over.
  const lockedElsewhere = useAppSelector(
    (state) => Boolean(openCaseId) && state.report.ui.lock === "shadowed",
  );
  const present = useMemo<PaneId[]>(
    () => [
      ...PANE_IDS.filter((pane) => openCaseId || !CASE_PANES.includes(pane)),
      ...(openCaseId
        ? (Object.keys(contents) as PaneId[]).filter(
            (pane) => priorPositionOf(pane) !== null,
          )
        : []),
    ],
    [openCaseId, contents],
  );
  const layoutPanelIds = useMemo(
    () =>
      [
        ...PANE_IDS,
        ...present.filter((pane) => priorPositionOf(pane) !== null),
      ].filter((pane) => !closed.includes(pane) && !popped.includes(pane)),
    [closed, popped, present],
  );
  const panels = useMemo<DockPanelDescriptor[]>(
    () =>
      present.map((pane) => {
        const config = WORKSTATION_CONFIG.panes.find(
          (entry) => entry.id === pane,
        );
        const isPopped = popped.includes(pane);
        return {
          id: pane,
          title: [
            { text: strings.panes[paneFamily(pane)] },
            ...(titleFacts?.[pane] ? [{ text: titleFacts[pane] }] : []),
          ],
          hint: strings.paneHints[paneFamily(pane)],
          chrome: config?.chrome ?? "pane",
          variant:
            openCaseId && config?.caseVariant
              ? config.caseVariant
              : config?.variant,
          min: config?.min,
          minHeight: config?.minHeight,
          theme: paneThemeOf(paneThemes, paneFamily(pane)),
          focused: screen === "workspace" && focused === pane,
          highlighted:
            screen === "workspace" &&
            (previewPane === pane || (focusHighlight && focused === pane)),
          folded: narrow && focused !== pane,
          attention: Boolean(attentionMarks[pane]),
          blur: lockedElsewhere && CASE_PANES.includes(paneFamily(pane)),
          notice: {
            title: strings.lock.title,
            body: strings.lock.body,
            actions: [
              {
                label: strings.lock.takeOver,
                onSelect: () =>
                  openCaseId &&
                  dispatch(reportActions.TAKE_LOCK({ caseId: openCaseId })),
              },
            ],
          },
          content: (
            <div className={styles.surface} data-surface={`pane.${pane}`}>
              {isPopped ? <PoppedPane pane={pane} /> : contents[pane]}
            </div>
          ),
          actions: (
            <CommandButton
              id={isPopped ? "dock.return" : "dock.popOut"}
              args={{ pane }}
              size={"small"}
            />
          ),
          close: {
            label: strings.dock.close,
            hint: strings.dock.closeHint,
            onClose: () =>
              dispatch(
                commandActions.INVOKE({
                  id: "dock.close",
                  args: { pane },
                  source: "pointer",
                }),
              ),
          },
        };
      }),
    [
      present,
      popped,
      strings,
      screen,
      previewPane,
      focusHighlight,
      paneThemes,
      focused,
      narrow,
      contents,
      dispatch,
      titleFacts,
      attentionMarks,
      lockedElsewhere,
      openCaseId,
    ],
  );
  const onLayout = useCallback(
    (next: DockState, source: DockSource) => {
      if (source === "user") dispatch(workstationActions.LAYOUT_CHANGED(next));
    },
    [dispatch],
  );
  const onFold = useCallback(
    (folded: string[]) =>
      dispatch(workstationActions.SET_FOLDED(folded as PaneId[])),
    [dispatch],
  );
  const onPanePress = useCallback(
    (pane: string) => {
      if (pane !== focused)
        dispatch(workstationActions.FOCUS_PANE(pane as PaneId));
    },
    [dispatch, focused],
  );
  return (
    <DockRoot
      layoutPanelIds={layoutPanelIds}
      panels={panels}
      copy={strings.dock}
      storageKey={STORAGE_KEY}
      layout={layout}
      hydrated={hydrated}
      defaults={WORKSTATION_CONFIG.defaultLayout}
      reset={reset}
      tuning={WORKSTATION_CONFIG.dock}
      command={command}
      onLayout={onLayout}
      onFold={onFold}
      onPanePress={onPanePress}
      moveKey={railExpanded}
      place={placePane}
      target={"worklist"}
      idleHint={(target) => <Welcome target={target} />}
    />
  );
};

export default WorkspaceDock;
