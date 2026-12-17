/**
 * Leader map: a matrix — rows are the leader areas (W, V, R, D, P, S), columns the letters A–Z,
 * cells the commands they run. The list beside it holds the commands of those areas that are not
 * on the leader yet; dragging one onto an empty cell of its own row binds it. A bound cell can be
 * dragged to another empty cell of its row, or removed. Each row has its own reset.
 */
import classnames from "classnames";
import { useMemo, useState, type DragEvent } from "react";
import { LuRotateCcw, LuX } from "react-icons/lu";
import Button from "@/components/button";
import Scroller from "@/components/scroller";
import { COMMANDS, findCommand } from "@/modules/command/catalog";
import { resolveCommandStrings } from "@/modules/command/strings";
import { formatUiString, useStrings } from "@/modules/i18n";
import { SHORTCUTS_CONFIG } from "@/modules/shortcuts/config";
import { shortcutsActions } from "@/modules/shortcuts/reducer";
import { selectKeymap } from "@/modules/shortcuts/selectors";
import { resolveShortcutViewStrings } from "@/modules/shortcuts/views/strings";
import styles from "@/modules/shortcuts/views/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** Letters of the matrix columns. */
export const LETTERS = Array.from({ length: 26 }, (_unused, index) =>
  String.fromCharCode(65 + index),
);

/** MIME type of a dragged command. */
const DRAG_TYPE = "application/x-workspace-command";

/** @returns The leader map view. */
export const LeaderMapView = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveShortcutViewStrings);
  const commandStrings = useStrings(resolveCommandStrings);
  const keymap = useAppSelector(selectKeymap);
  const [query, setQuery] = useState("");
  const cells = useMemo(() => {
    const map = new Map<string, string>();
    keymap.forEach((binding) => {
      const command = findCommand(binding.command);
      if (command && binding.leader)
        map.set(`${command.area}:${binding.leader}`, binding.command);
    });
    return map;
  }, [keymap]);
  const leaderAreas = new Set<string>(
    SHORTCUTS_CONFIG.areas.map((entry) => entry.area),
  );
  const unplaced = COMMANDS.filter(
    (command) =>
      leaderAreas.has(command.area) &&
      !keymap.find((binding) => binding.command === command.id)?.leader &&
      commandStrings.titles[command.id]
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const drop = (area: string, letter: string) => (event: DragEvent) => {
    event.preventDefault();
    const id = event.dataTransfer.getData(DRAG_TYPE);
    const command = findCommand(id);
    if (!command || command.area !== area || cells.has(`${area}:${letter}`))
      return;
    dispatch(
      shortcutsActions.SET_BINDING({
        command: id,
        binding: { leader: letter },
      }),
    );
  };
  const dragStart = (id: string) => (event: DragEvent) => {
    event.dataTransfer.setData(DRAG_TYPE, id);
    event.dataTransfer.effectAllowed = "move";
  };
  return (
    <div className={styles.leaderView}>
      <Scroller className={styles.matrixColumn} axes={"horizontal"}>
        <div className={styles.matrix} role={"grid"}>
          <div className={styles.matrixHead} role={"row"}>
            <span />
            {LETTERS.map((letter) => (
              <span
                key={letter}
                className={`${styles.columnLetter} mono`}
                role={"columnheader"}
              >
                {letter}
              </span>
            ))}
          </div>
          {SHORTCUTS_CONFIG.areas.map(({ letter: areaKey, area }) => (
            <div key={area} className={styles.matrixRow} role={"row"}>
              <span className={styles.rowHead} role={"rowheader"}>
                <span className={`${styles.rowLetter} mono`}>{areaKey}</span>
                <span className={"truncate"}>{commandStrings.areas[area]}</span>
                <Button
                  variant={"icon"}
                  size={"small"}
                  Icon={LuRotateCcw}
                  aria-label={formatUiString(strings.leaderMap.resetRow, {
                    area: commandStrings.areas[area],
                  })}
                  data-hint={formatUiString(strings.leaderMap.resetRow, {
                    area: commandStrings.areas[area],
                  })}
                  onClick={() =>
                    dispatch(
                      shortcutsActions.RESET_BINDINGS(
                        COMMANDS.filter((command) => command.area === area).map(
                          (command) => command.id,
                        ),
                      ),
                    )
                  }
                />
              </span>
              {LETTERS.map((letter) => {
                const id = cells.get(`${area}:${letter}`);
                return (
                  <span
                    key={letter}
                    role={"gridcell"}
                    className={classnames(styles.cell, {
                      [styles._bound]: Boolean(id),
                    })}
                    data-hint={
                      id
                        ? commandStrings.titles[id]
                        : strings.leaderMap.dropHint
                    }
                    onDragOver={(event) => !id && event.preventDefault()}
                    onDrop={drop(area, letter)}
                    draggable={Boolean(id)}
                    onDragStart={id ? dragStart(id) : undefined}
                  >
                    {id ? (
                      <>
                        <span className={styles.cellName}>
                          {commandStrings.short[id]}
                        </span>
                        <button
                          type={"button"}
                          className={styles.cellRemove}
                          aria-label={strings.leaderMap.remove}
                          data-hint={strings.leaderMap.remove}
                          onClick={() =>
                            dispatch(
                              shortcutsActions.SET_BINDING({
                                command: id,
                                binding: { leader: null },
                              }),
                            )
                          }
                        >
                          <LuX aria-hidden={"true"} />
                        </button>
                      </>
                    ) : null}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
        <p className={`${styles.caption} wrap`}>
          {formatUiString(strings.leaderMap.footer, {
            leader: SHORTCUTS_CONFIG.leader.label,
          })}
        </p>
      </Scroller>
      <aside className={styles.unplaced}>
        <input
          className={styles.search}
          value={query}
          placeholder={strings.leaderMap.find}
          aria-label={strings.leaderMap.find}
          onChange={(event) => setQuery(event.target.value)}
        />
        <p className={styles.caption}>{strings.leaderMap.notOnLeader}</p>
        <ul className={styles.unplacedList}>
          {unplaced.map((command) => (
            <li
              key={command.id}
              className={styles.unplacedItem}
              draggable
              onDragStart={dragStart(command.id)}
              data-hint={strings.leaderMap.dropHint}
            >
              <span className={`${styles.rowLetter} mono`}>
                {
                  SHORTCUTS_CONFIG.areas.find(
                    (entry) => entry.area === command.area,
                  )?.letter
                }
              </span>
              <span className={"truncate"}>
                {commandStrings.titles[command.id]}
              </span>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
};

export default LeaderMapView;
