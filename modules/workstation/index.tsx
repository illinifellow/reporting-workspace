/**
 * The workstation: the black base layer with the side bar on the left, the dock of pane tiles
 * (or a full screen: Settings, Stats) and the status bar at the bottom, plus the command palette.
 *
 * Mounting it starts the shell (`workstation/START`: profile, saved arrangement, preferences,
 * shortcuts, window family) and the keyboard layer. The dock stays mounted under a full screen,
 * so every pane keeps its state while Settings is open. What each pane holds is the page's
 * business (`contents`); so are extra status-bar segments and the welcome screen's workload.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { HoverHintProvider } from "@/components/hoverHint";
import { CommandPalette } from "@/modules/command/palette";
import { SettingsScreen } from "@/modules/settings";
import { useKeyboardLayer } from "@/modules/shortcuts/useKeyboardLayer";
import { StatusBar } from "@/modules/status/statusBar";
import { Rail } from "@/modules/workstation/components/rail";
import { StatsScreen } from "@/modules/workstation/components/statsScreen";
import { WorkspaceDock } from "@/modules/workstation/components/workspaceDock";
import type { PaneId } from "@/modules/workstation/panes";
import { workstationActions } from "@/modules/workstation/reducer";
import { selectScreen } from "@/modules/workstation/selectors";
import styles from "@/modules/workstation/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** Props of {@link Workstation}. */
export interface WorkstationProps {
  /** The body of each pane. */
  contents: Readonly<Record<PaneId, ReactNode>>;
  /** Extra segments at the right of the status bar. */
  statusSegments?: ReactNode;
  /** Workload chips for the welcome screen. */
  workload?: ReactNode;
  /** Short facts after pane names, e.g. the worklist's "6 unread". */
  titleFacts?: Readonly<Partial<Record<PaneId, string>>>;
}

/**
 * The shell inside the providers (the keyboard layer needs the store).
 *
 * @param props - {@link WorkstationProps}.
 * @returns The shell.
 */
const Shell = ({
  contents,
  statusSegments,
  workload,
  titleFacts,
}: WorkstationProps) => {
  const dispatch = useAppDispatch();
  const screen = useAppSelector(selectScreen);
  const dockRef = useRef<HTMLDivElement>(null);
  useKeyboardLayer();
  // React 18 has no `inert` prop; the DOM property is set directly.
  useEffect(() => {
    if (dockRef.current) dockRef.current.inert = screen !== "workspace";
  }, [screen]);
  useEffect(() => {
    dispatch(workstationActions.START());
  }, [dispatch]);
  return (
    <div className={styles.workstation}>
      <Rail />
      <main className={styles.stage}>
        {/* THE DOCK STAYS LAID OUT UNDER A SCREEN, so every pane keeps its size and state; `inert`
            takes it out of reach (pointer, focus, assistive technology) and the screen covers it. */}
        <div
          ref={dockRef}
          className={styles.dock}
          aria-hidden={screen === "workspace" ? undefined : true}
        >
          <WorkspaceDock
            contents={contents}
            workload={workload}
            titleFacts={titleFacts}
          />
        </div>
        {screen === "settings" ? (
          <div className={styles.screen}>
            <SettingsScreen />
          </div>
        ) : null}
        {screen === "stats" ? (
          <div className={`${styles.screen} ${styles._padded}`}>
            <StatsScreen />
          </div>
        ) : null}
      </main>
      <StatusBar trailing={statusSegments} />
      <CommandPalette />
    </div>
  );
};

/**
 * @param props - {@link WorkstationProps}.
 * @returns The workstation.
 */
export const Workstation = (props: WorkstationProps) => (
  <HoverHintProvider>
    <Shell {...props} />
  </HoverHintProvider>
);

export default Workstation;
