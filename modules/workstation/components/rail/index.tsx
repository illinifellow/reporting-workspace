/**
 * The side bar: the black base layer on the left, the workstation's only chrome besides the
 * status bar. Every item leads somewhere.
 *
 * Workspace — one row per pane, and a pane manager: the highlighted row is the focused pane;
 * a click focuses it (shows a closed pane, expands a collapsed one, raises a popped one's
 * window). Expanded, each row carries its state in words and its actions (collapse or expand,
 * close or show, own window or return); collapsed, the same actions open from the icon's
 * context menu. Preferences — Settings. Below — Search (the command palette), Stats, the
 * microphone (the voice pane), Sync (the sync centre, with a badge only when something waits)
 * and the reader's avatar (Profile settings). Every action goes through its command.
 */
import classnames from "classnames";
import { useState, type MouseEvent } from "react";
import { LuPanelLeftClose, LuPanelLeftOpen } from "react-icons/lu";
import { useDwellHint } from "@/components/dwellhint";
import { commandActions } from "@/modules/command/reducer";
import { CommandButton } from "@/modules/command/commandButton";
import { useCommand } from "@/modules/command/useCommand";
import { formatUiString, useStrings } from "@/modules/i18n";
import { UserAvatar } from "@/modules/user/avatar";
import { selectProfile, selectRole } from "@/modules/user/selectors";
import { SyncCentre } from "@/modules/workstation/components/syncCentre";
import type { PaneId } from "@/modules/workstation/panes";
import {
  selectPaneStatuses,
  selectRailExpanded,
  selectScreen,
  selectSyncOpen,
  type PaneStatus,
} from "@/modules/workstation/selectors";
import { resolveWorkstationStrings } from "@/modules/workstation/strings";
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

/**
 * One rail item: an icon tile (and a label when the bar is expanded) running a command.
 *
 * @param props.id - Command id.
 * @param props.label - Visible label.
 * @param props.active - Whether the item is the current place.
 * @param props.meta - Muted second line (expanded only).
 * @param props.onContextMenu - Context menu handler.
 * @param props.badge - Short badge text, shown only when something waits.
 * @returns The item.
 */
const RailItem = ({
  id,
  args,
  label,
  active = false,
  meta,
  onContextMenu,
  badge,
  tooltip = true,
}: {
  id: string;
  args?: unknown;
  label: string;
  active?: boolean;
  meta?: string;
  onContextMenu?: (event: MouseEvent) => void;
  badge?: string;
  /** Show the browser tooltip; off where the label is on screen and the tip would cover the row. */
  tooltip?: boolean;
}) => {
  const view = useCommand(id, args);
  const hintHandlers = useDwellHint(view.hint);
  const Icon = view.icon;
  return (
    <button
      {...hintHandlers}
      type={"button"}
      className={classnames(styles.item, { [styles._active]: active })}
      aria-current={active || undefined}
      aria-label={label}
      title={tooltip ? view.hint : undefined}
      disabled={view.blocked !== null}
      onClick={() => view.invoke("pointer")}
      onContextMenu={onContextMenu}
      data-surface={`rail.${id}`}
    >
      <span className={styles.tile}>
        {Icon ? <Icon className={styles.icon} aria-hidden={"true"} /> : null}
        {badge ? <span className={`${styles.badge} mono`}>{badge}</span> : null}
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
        <CommandButton id={`dock.focus.${status.pane}`} size={"small"} />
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

/** @returns The side bar. */
export const Rail = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveWorkstationStrings);
  const expanded = useAppSelector(selectRailExpanded);
  const screen = useAppSelector(selectScreen);
  const statuses = useAppSelector(selectPaneStatuses);
  const syncOpen = useAppSelector(selectSyncOpen);
  const profile = useAppSelector(selectProfile);
  const role = useAppSelector(selectRole);
  const [menuPane, setMenuPane] = useState<PaneId | null>(null);
  const toggleHint = expanded ? strings.rail.collapse : strings.rail.expand;
  const toggleHandlers = useDwellHint(toggleHint);
  const avatarHint = profile
    ? formatUiString(strings.rail.avatarHint, {
        name: profile.displayName,
        role: role ?? "",
      })
    : "";
  const avatarHandlers = useDwellHint(avatarHint);
  const ToggleIcon = expanded ? LuPanelLeftClose : LuPanelLeftOpen;
  return (
    <nav
      className={classnames(styles.rail, { [styles._expanded]: expanded })}
      aria-label={strings.rail.workspace}
    >
      <button
        {...toggleHandlers}
        type={"button"}
        className={styles.toggle}
        aria-label={toggleHint}
        aria-expanded={expanded}
        title={toggleHint}
        onClick={() =>
          dispatch(
            commandActions.INVOKE({ id: "dock.toggleRail", source: "pointer" }),
          )
        }
      >
        <ToggleIcon aria-hidden={"true"} />
      </button>
      <p className={styles.section}>{strings.rail.workspace}</p>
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
              active={screen === "workspace" && status.focused}
              tooltip={!expanded}
              meta={
                paneStateWord(status) === "open"
                  ? undefined
                  : strings.rail.states[paneStateWord(status)]
              }
              onContextMenu={(event) => {
                event.preventDefault();
                setMenuPane(menuPane === status.pane ? null : status.pane);
              }}
            />
            {status.available && (expanded || menuPane === status.pane) ? (
              <span
                className={classnames(styles.paneMenu, {
                  [styles._floating]: !expanded,
                })}
                aria-label={formatUiString(strings.rail.menu, {
                  pane: strings.panes[status.pane],
                })}
                onClick={() => setMenuPane(null)}
              >
                <PaneActions status={status} />
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      <p className={styles.section}>{strings.rail.preferences}</p>
      <ul className={styles.list}>
        <li>
          <RailItem
            id={"settings.open"}
            label={strings.rail.settings}
            active={screen === "settings"}
          />
        </li>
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
            id={"voice.panel.toggle"}
            label={strings.rail.voice}
            active={
              statuses.find((status) => status.pane === "voice")?.closed ===
              false
            }
          />
        </li>
        <li className={styles.syncRow}>
          <RailItem
            id={"sync.open"}
            label={strings.rail.sync}
            active={syncOpen}
          />
          {syncOpen ? <SyncCentre /> : null}
        </li>
      </ul>
      <button
        {...avatarHandlers}
        type={"button"}
        className={styles.avatarButton}
        aria-label={avatarHint}
        title={avatarHint}
        onClick={() =>
          dispatch(
            commandActions.INVOKE({
              id: "settings.profile",
              source: "pointer",
            }),
          )
        }
      >
        <UserAvatar className={styles.avatar} />
        <span className={styles.text}>
          <span className={`${styles.label} truncate`}>
            {profile?.displayName}
          </span>
          <span className={`${styles.meta} truncate`}>{role}</span>
        </span>
      </button>
    </nav>
  );
};

export default Rail;
