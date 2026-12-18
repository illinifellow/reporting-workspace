/**
 * The workstation: the black base layer with the side bar on the left, the dock of pane tiles
 * (or a full screen: Settings, Stats) and the status bar at the bottom, plus the command palette.
 *
 * Mounting it starts the shell (`workstation/START`: profile, saved arrangement, preferences,
 * shortcuts, window family) and the keyboard layer. The dock stays mounted under a full screen,
 * so every pane keeps its state while Settings is open. What each pane holds is the page's
 * business (`contents`); so are extra status-bar segments.
 */
import { selectOpenCaseId } from "@/modules/case/selectors";
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { SURFACE_SELECTOR, useDismissOnOutside } from "@/components/dismiss";
import { HoverHintProvider } from "@/components/hoverHint";
import { usePresence } from "@/components/presence";
// By its index: `modules/command/palette.yaml` shares the folder's name and would resolve first.
import { CommandPalette } from "@/modules/command/palette/index";
import { useDesktopMenu } from "@/modules/desktop";
import { Notices } from "@/modules/notices";
import { SettingsScreen } from "@/modules/settings";
import { useKeyboardLayer } from "@/modules/shortcuts/useKeyboardLayer";
import { StatsScreen } from "@/modules/stats";
import { StatusBar } from "@/modules/status/statusBar";
import { VoiceFloating, VoiceGlow, VoiceStatus } from "@/modules/voice";
import {
  selectListeningSince,
  selectVoiceListen,
} from "@/modules/voice/selectors";
import { Rail } from "@/modules/workstation/components/rail";
import { WorkspaceDock } from "@/modules/workstation/components/workspaceDock";
import type { PaneId } from "@/modules/workstation/panes";
import { workstationActions } from "@/modules/workstation/reducer";
import {
  selectScreen,
  selectWorkspaceReady,
} from "@/modules/workstation/selectors";
import styles from "@/modules/workstation/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { ErrorScreen } from "@/modules/error/screen";
import { useStrings } from "@/modules/i18n";
import { userActions } from "@/modules/user/reducer";
import { selectReaderFailed } from "@/modules/user/selectors";
import { resolveWorkstationStrings } from "@/modules/workstation/strings";

/** Props of {@link Workstation}. */
export interface WorkstationProps {
  /** The body of each pane (configured panes and the open case's prior viewer panes). */
  contents: Readonly<Partial<Record<PaneId, ReactNode>>>;
  /** Extra segments at the right of the status bar. */
  statusSegments?: ReactNode;
  /** Short facts after pane names, e.g. the worklist's "6 unread". */
  titleFacts?: Readonly<Partial<Record<PaneId, string>>>;
}

/** The controls that open a screen: they toggle it themselves, so their press is not outside. */
const SCREEN_TOGGLES =
  '[data-command="stats.open"], [data-command="settings.open"]';

/**
 * A full screen over the dock: fades in as it opens and out as it closes, so switching from one
 * screen to another, or back to the workspace, cross-fades. A press in the shell outside the
 * screen's surfaces (its elements carrying the dismiss surface mark) goes back to the workspace; the
 * rail items that open a screen keep their own toggle, and floaters portalled out of the shell
 * never count.
 *
 * @param props.open - Whether the screen shows.
 * @param props.shell - The shell element; presses beyond it are not outside the screen.
 * @param props.children - The screen.
 * @returns The screen while open or leaving, otherwise nothing.
 */
const FullScreen = ({
  open,
  shell,
  children,
}: {
  open: boolean;
  shell: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) => {
  const dispatch = useAppDispatch();
  const presence = usePresence<HTMLDivElement>(open);
  useDismissOnOutside(
    () => presence.ref.current?.querySelectorAll(SURFACE_SELECTOR) ?? [],
    () => dispatch(workstationActions.OPEN_SCREEN("workspace")),
    { enabled: open, within: () => shell.current, ignore: SCREEN_TOGGLES },
  );
  return presence.mounted ? (
    <div ref={presence.ref} {...presence.exitProps} className={styles.screen}>
      {children}
    </div>
  ) : null;
};

/**
 * The shell inside the providers (the keyboard layer needs the store).
 *
 * @param props - {@link WorkstationProps}.
 * @returns The shell.
 */
const Shell = ({ contents, statusSegments, titleFacts }: WorkstationProps) => {
  const dispatch = useAppDispatch();
  const screen = useAppSelector(selectScreen);
  // The global preloader (`modules/boot`) covers the window until the workspace is ready; the shell
  // stays hidden under it, so no half-drawn frame is ever painted.
  const ready = useAppSelector(selectWorkspaceReady);
  const readerFailed = useAppSelector(selectReaderFailed);
  const strings = useStrings(resolveWorkstationStrings);
  const caseOpen = useAppSelector(selectOpenCaseId) !== null;
  // The voice state takes the status slot exactly while it draws something: listening, with a start.
  const voiceListen = useAppSelector(selectVoiceListen);
  const listeningSince = useAppSelector(selectListeningSince);
  const voiceListening = voiceListen === "listening" && listeningSince !== null;
  const dockRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  useKeyboardLayer();
  useDesktopMenu();
  // React 18 has no `inert` prop; the DOM property is set directly.
  useEffect(() => {
    if (dockRef.current) dockRef.current.inert = screen !== "workspace";
  }, [screen]);
  useEffect(() => {
    dispatch(workstationActions.START());
  }, [dispatch]);
  // Nothing of the workspace shows before the reader is known: until `GET /api/me` answers the
  // preloader covers it, and a failed answer shows only its error with a retry.
  if (readerFailed)
    return (
      <ErrorScreen
        heading={strings.reader.heading}
        message={strings.reader.message}
        actionLabel={strings.reader.retry}
        onAction={() => dispatch(userActions.GET_ME())}
      />
    );
  return (
    <div
      ref={shellRef}
      className={styles.workstation}
      data-booting={ready ? undefined : true}
      // While a case is open the ground is plain: the reading surface carries no wash.
      data-ground={caseOpen ? "flat" : undefined}
    >
      <Rail />
      <main className={styles.stage}>
        {/* THE DOCK STAYS LAID OUT UNDER A SCREEN, so every pane keeps its size and state; `inert`
            takes it out of reach (pointer, focus, assistive technology) and the screen covers it. */}
        <div
          ref={dockRef}
          className={styles.dock}
          aria-hidden={screen === "workspace" ? undefined : true}
        >
          <WorkspaceDock contents={contents} titleFacts={titleFacts} />
        </div>
        <FullScreen open={screen === "settings"} shell={shellRef}>
          <SettingsScreen />
        </FullScreen>
        <FullScreen open={screen === "stats"} shell={shellRef}>
          <StatsScreen />
        </FullScreen>
      </main>
      <StatusBar
        trailing={statusSegments}
        leading={voiceListening ? <VoiceStatus /> : null}
        backdrop={<VoiceGlow />}
      />
      <VoiceFloating />
      <CommandPalette />
      <Notices />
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
