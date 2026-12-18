/**
 * The side bar: the black base layer on the left, the workstation's only chrome besides the
 * status bar. Every item leads somewhere.
 *
 * On top, one row per pane, and a pane manager: the highlighted row is the focused pane;
 * a click focuses it (shows a closed pane, expands a collapsed one, raises a popped one's
 * window). Expanded, each row carries its state in words and its actions (collapse or expand,
 * close or show, own window or return); collapsed, the same actions open from the icon's
 * context menu. Below — Search (the command palette), Stats, Voice (the microphone and the voice pane), Sync
 * (the sync centre, with a badge only when something waits), Settings, the theme switch at the
 * bottom of the rail, and the reader's avatar (the avatar menu of `modules/user/menu/config.yaml`). Every action goes through its command. A slim handle on the right edge,
 * shown while the pointer is over the side bar, toggles it on a click and, dragged, follows the
 * pointer between the two widths and snaps to the nearer one on release.
 */
import classnames from "classnames";
import {
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { useHoverHint } from "@/components/hoverHint";
import { selectAttentionMarks } from "@/modules/attention/selectors";
import { usePresence } from "@/components/presence";
import { StatusMark, type StatusMarkState } from "@/components/statusmark";
import { commandActions } from "@/modules/command/reducer";
import { CommandButton } from "@/modules/command/commandButton";
import { useCommand } from "@/modules/command/useCommand";
import { formatUiString, useStrings } from "@/modules/i18n";
import { UserAvatar } from "@/modules/user/avatar";
import { UserMenu } from "@/modules/user/menu";
import { selectProfile, selectRole } from "@/modules/user/selectors";
import { WORKSTATION_CONFIG } from "@/modules/workstation/config";
import { SyncCentre } from "@/modules/workstation/components/syncCentre";
import type { PaneId } from "@/modules/workstation/panes";
import {
  selectListening,
  selectPaneStatuses,
  selectRailExpanded,
  selectScreen,
  selectSyncOpen,
  selectSyncStatus,
  SERVER_SYNC_STATUS,
  type PaneStatus,
} from "@/modules/workstation/selectors";
import { workstationActions } from "@/modules/workstation/reducer";
import { resolveWorkstationStrings } from "@/modules/workstation/strings";
import { useListenPress } from "@/modules/workstation/useListenPress";
import styles from "@/modules/workstation/components/rail/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/**
 * The state word of a pane.
 *
 * @param status - The pane's status.
 * @returns `empty` (needs an open case), `closed`, `popped`, `collapsed` or `open`.
 */
export const paneStateWord = (
  status: PaneStatus,
): "closed" | "popped" | "collapsed" | "open" | "empty" =>
  !status.available
    ? "empty"
    : status.closed
      ? "closed"
      : status.popped
        ? "popped"
        : status.folded
          ? "collapsed"
          : "open";

/** A store that never changes, for telling the hydrating render from the ones after it. */
const subscribeNever = () => () => undefined;

/**
 * Whether the client has hydrated: `false` on the server and while hydrating, `true` after.
 *
 * @returns The flag.
 */
const useHydrated = (): boolean =>
  useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );

/** Pointer travel (px) after which a press on the handle is a drag rather than a click. */
const DRAG_SLOP_PX = WORKSTATION_CONFIG.railDragSlop;

/**
 * One rail item: an icon tile (and a label when the bar is expanded) running a command.
 *
 * @param props.id - Command id.
 * @param props.label - Visible label.
 * @param props.active - Whether the item is the current place (its tile lit).
 * @param props.pressed - Whether the item's toggle is on (its tile lit and `aria-pressed`).
 * @param props.bare - A pane item: no tile plate in any state, the glyph brightens on hover.
 * @param props.dim - Whether the glyph is greyed like a disabled one while staying pressable.
 * @param props.onPoint - Called with `true` while the pointer or focus is on the item, `false`
 *   when it leaves; absent: none.
 * @param props.onPress - Replaces the click's command run (a press-and-hold item); absent: the
 *   click runs the command.
 * @param props.meta - Muted second line (expanded only).
 * @param props.onContextMenu - Context menu handler.
 * @param props.badge - Short badge text, shown only when something waits.
 * @param props.mark - A status mark on the glyph's top-right (its {@link StatusMarkState}) and its
 *   words, which replace the hint and describe the button to assistive technology; absent: no mark
 *   (a mark leaving shrinks out).
 * @returns The item.
 */
const RailItem = ({
  id,
  args,
  label,
  active = false,
  pressed,
  bare = false,
  dim = false,
  onPoint,
  onPress,
  meta,
  onContextMenu,
  badge,
  mark,
}: {
  id: string;
  args?: unknown;
  label: string;
  active?: boolean;
  pressed?: boolean;
  bare?: boolean;
  dim?: boolean;
  onPoint?: (on: boolean) => void;
  onPress?: {
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void;
    onPointerUp: () => void;
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  };
  meta?: string;
  onContextMenu?: (event: MouseEvent) => void;
  badge?: string;
  mark?: {
    state: StatusMarkState;
    hint: string;
  };
}) => {
  const view = useCommand(id, args);
  // The hint shows in the status bar (no browser tooltip); a mark's words replace it.
  const hintHandlers = useHoverHint(mark?.hint ?? view.hint);
  const Icon = view.icon;
  const point = (on: boolean, handler?: () => void) => () => {
    handler?.();
    onPoint?.(on);
  };
  return (
    <button
      {...hintHandlers}
      onPointerEnter={point(true, hintHandlers.onPointerEnter)}
      onPointerLeave={point(false, hintHandlers.onPointerLeave)}
      onFocus={point(true, hintHandlers.onFocus)}
      onBlur={point(false, hintHandlers.onBlur)}
      type={"button"}
      className={classnames(styles.item, {
        [styles._active]: active,
        [styles._on]: pressed,
        [styles._bare]: bare,
        [styles._dim]: dim,
      })}
      aria-current={active || undefined}
      aria-pressed={pressed}
      aria-label={label}
      aria-description={mark?.hint}
      disabled={view.blocked !== null}
      onClick={onPress ? undefined : () => view.invoke("pointer")}
      {...onPress}
      onContextMenu={onContextMenu}
      data-surface={`rail.${id}`}
      data-command={id}
    >
      <span className={styles.tile}>
        {Icon ? <Icon className={styles.icon} aria-hidden={"true"} /> : null}
        {badge ? <span className={`${styles.badge} mono`}>{badge}</span> : null}
        <StatusMark state={mark?.state ?? "none"} className={styles.mark} />
      </span>
      <span className={styles.text}>
        <span className={`${styles.label} truncate`}>{label}</span>
        {meta ? (
          <span className={`${styles.meta} truncate`}>{meta}</span>
        ) : null}
      </span>
    </button>
  );
};

/**
 * The per-pane actions: collapse or expand, close or show, own window or return.
 *
 * @param props.status - The pane's status.
 * @returns The action buttons.
 */
const PaneActions = ({ status }: { status: PaneStatus }) => {
  const args = { pane: status.pane };
  return (
    <span className={styles.actions}>
      <CommandButton id={"dock.toggleCollapse"} args={args} size={"small"} />
      {status.closed ? (
        <CommandButton id={"dock.show"} args={args} size={"small"} />
      ) : (
        <CommandButton id={"dock.close"} args={args} size={"small"} />
      )}
      <CommandButton
        id={status.popped ? "dock.return" : "dock.popOut"}
        args={args}
        size={"small"}
      />
    </span>
  );
};

/**
 * A pane's actions floating beside its rail item while the rail is narrow; fades out on the shared
 * exit motion when it closes.
 *
 * @param props.open - Whether the menu shows.
 * @param props.label - Its accessible name.
 * @param props.onClose - Closes it once an action ran.
 * @param props.status - The pane's status.
 * @returns The floating menu while open or leaving, otherwise nothing.
 */
const FloatingPaneMenu = ({
  open,
  label,
  onClose,
  status,
}: {
  open: boolean;
  label: string;
  onClose: () => void;
  status: PaneStatus;
}) => {
  const presence = usePresence<HTMLSpanElement>(open);
  if (!presence.mounted) return null;
  return (
    <span
      ref={presence.ref}
      {...presence.exitProps}
      className={classnames(styles.paneMenu, styles._floating)}
      aria-label={label}
      onClick={onClose}
    >
      <PaneActions status={status} />
    </span>
  );
};

/** @returns The side bar. */
export const Rail = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveWorkstationStrings);
  const expanded = useAppSelector(selectRailExpanded);
  const screen = useAppSelector(selectScreen);
  const statuses = useAppSelector(selectPaneStatuses);
  const attentionMarks = useAppSelector(selectAttentionMarks);
  /** A closed pane asking for attention wears a breathing dot saying why; any other pane none. */
  const attentionMark = (status: PaneStatus) => {
    const reason = attentionMarks[status.pane];
    return status.closed && reason
      ? { state: "pending" as const, hint: strings.rail.attention[reason] }
      : undefined;
  };
  const syncOpen = useAppSelector(selectSyncOpen);
  // The server knows nothing of this computer's queue or connection: until hydration ends the
  // rail shows the mark the server drew, so a page opened offline hydrates without a mismatch.
  const hydrated = useHydrated();
  const clientSyncStatus = useAppSelector(selectSyncStatus);
  const syncStatus = hydrated ? clientSyncStatus : SERVER_SYNC_STATUS;
  const profile = useAppSelector(selectProfile);
  const role = useAppSelector(selectRole);
  const [menuPane, setMenuPane] = useState<PaneId | null>(null);
  const listening = useAppSelector(selectListening);
  const listenPress = useListenPress(listening);
  const toggleCommand = useCommand("dock.toggleRail");
  const toggleHint = toggleCommand.hint;
  const toggleHandlers = useHoverHint(toggleHint);
  const avatarHint = profile
    ? formatUiString(strings.rail.avatarHint, {
        name: profile.displayName,
        role: role ?? "",
      })
    : "";
  const navRef = useRef<HTMLElement>(null);
  const drag = useRef<{
    startX: number;
    startWidth: number;
    midWidth: number;
    moved: boolean;
  } | null>(null);
  const toggleRail = () =>
    dispatch(
      commandActions.INVOKE({ id: "dock.toggleRail", source: "pointer" }),
    );
  /**
   * Starts a drag of the handle: measures both widths through the clamp the stylesheet applies
   * (a tiny and a huge drag width), so the snap point is the middle between them.
   */
  const onHandleDown = (event: PointerEvent<HTMLButtonElement>) => {
    const nav = navRef.current;
    if (!nav || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const startWidth = nav.getBoundingClientRect().width;
    nav.dataset.dragging = "true";
    nav.style.setProperty("--railDragWidth", "0px");
    const collapsedWidth = nav.getBoundingClientRect().width;
    nav.style.setProperty("--railDragWidth", `${Number.MAX_SAFE_INTEGER}px`);
    const expandedWidth = nav.getBoundingClientRect().width;
    nav.style.setProperty("--railDragWidth", `${startWidth}px`);
    drag.current = {
      startX: event.clientX,
      startWidth,
      midWidth: (collapsedWidth + expandedWidth) / 2,
      moved: false,
    };
  };
  const onHandleMove = (event: PointerEvent<HTMLButtonElement>) => {
    const nav = navRef.current;
    if (!nav || !drag.current) return;
    const dx = event.clientX - drag.current.startX;
    if (Math.abs(dx) > DRAG_SLOP_PX) drag.current.moved = true;
    nav.style.setProperty(
      "--railDragWidth",
      `${drag.current.startWidth + dx}px`,
    );
  };
  /** Ends a drag: the side bar snaps to the nearer of its two states; a press without a drag toggles. */
  const onHandleUp = () => {
    const nav = navRef.current;
    const ended = drag.current;
    drag.current = null;
    if (!nav || !ended) return;
    const width = nav.getBoundingClientRect().width;
    delete nav.dataset.dragging;
    nav.style.removeProperty("--railDragWidth");
    if (!ended.moved || width >= ended.midWidth !== expanded) toggleRail();
  };
  return (
    <nav
      ref={navRef}
      className={classnames(styles.rail, { [styles._expanded]: expanded })}
      data-rail={expanded ? "expanded" : "collapsed"}
      aria-label={strings.rail.workspace}
    >
      <button
        {...toggleHandlers}
        type={"button"}
        className={styles.handle}
        aria-label={expanded ? strings.rail.collapse : strings.rail.expand}
        aria-expanded={expanded}
        onPointerDown={onHandleDown}
        onPointerMove={onHandleMove}
        onPointerUp={onHandleUp}
        onPointerCancel={onHandleUp}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            toggleRail();
          }
        }}
      />
      <ul className={styles.list}>
        {statuses.map((status) => (
          <li
            key={status.pane}
            className={styles.paneRow}
            data-state={paneStateWord(status)}
          >
            <RailItem
              id={`dock.focus.${status.pane}`}
              label={strings.panes[status.pane]}
              bare
              dim={!status.available || status.closed}
              onPoint={(on) =>
                dispatch(
                  workstationActions.PREVIEW_PANE(on ? status.pane : null),
                )
              }
              meta={
                paneStateWord(status) === "open"
                  ? undefined
                  : strings.rail.states[paneStateWord(status)]
              }
              onContextMenu={(event) => {
                event.preventDefault();
                setMenuPane(menuPane === status.pane ? null : status.pane);
              }}
              mark={attentionMark(status)}
            />
            {status.available && expanded ? (
              <span
                className={styles.paneMenu}
                aria-label={formatUiString(strings.rail.menu, {
                  pane: strings.panes[status.pane],
                })}
                onClick={() => setMenuPane(null)}
              >
                <PaneActions status={status} />
              </span>
            ) : (
              <FloatingPaneMenu
                open={status.available && menuPane === status.pane}
                label={formatUiString(strings.rail.menu, {
                  pane: strings.panes[status.pane],
                })}
                onClose={() => setMenuPane(null)}
                status={status}
              />
            )}
          </li>
        ))}
      </ul>
      <ul className={classnames(styles.list, styles._bottom)}>
        <li>
          <RailItem id={"commands.palette"} label={strings.rail.search} />
        </li>
        <li>
          <RailItem
            id={"stats.open"}
            label={strings.rail.stats}
            active={screen === "stats"}
          />
        </li>
        <li>
          <RailItem
            id={"voice.listen"}
            label={strings.rail.listen}
            pressed={listening}
            onPress={listenPress}
            // Listening is told by the shared status mark, breathing on the glyph's corner like the
            // Sync item's, not by a lit plate.
            mark={
              listening
                ? { state: "pending", hint: strings.rail.listening }
                : undefined
            }
          />
        </li>
        <li className={styles.syncRow}>
          <RailItem
            id={"sync.open"}
            label={strings.rail.sync}
            active={syncOpen}
            mark={{
              state: syncStatus.mark,
              hint: strings.rail.syncStates[syncStatus.word],
            }}
          />
          <SyncCentre open={syncOpen} />
        </li>
        <li>
          <RailItem
            id={"settings.open"}
            label={strings.rail.settings}
            active={screen === "settings"}
          />
        </li>
        <li>
          <RailItem id={"profile.toggleTheme"} label={strings.rail.theme} />
        </li>
      </ul>
      <UserMenu
        className={styles.avatarButton}
        label={avatarHint}
        placement={"right-end"}
        trigger={
          <>
            <UserAvatar className={styles.avatar} />
            <span className={styles.text}>
              <span className={`${styles.label} truncate`}>
                {profile?.displayName}
              </span>
              <span className={`${styles.meta} truncate`}>{role}</span>
            </span>
          </>
        }
      />
    </nav>
  );
};

export default Rail;
