/**
 * List view: every command with its chord and leader keys, a search over titles and keys, and
 * the filters "Modified" and "Conflicts". A row records a new chord in place (the next keys
 * pressed; Escape cancels) or clears it with the icons before its keys, and resets the command to
 * its default from the actions column. Rows sit on the settings grid: the keys end where every
 * section's values end, the reset sits in the same fixed actions column.
 */
import classnames from "classnames";
import { useState, type KeyboardEvent } from "react";
import { LuCircleDot, LuRotateCcw, LuX } from "react-icons/lu";
import Button, { COMPACT } from "@/components/button";
import { KeyBadge } from "@/components/keyBadge";
import { COMMANDS } from "@/modules/command/catalog";
import { leaderKeysOf } from "@/modules/command/useCommand";
import { resolveCommandStrings } from "@/modules/command/strings";
import { useStrings } from "@/modules/i18n";
import { chordFromEvent, chordKeys } from "@/modules/shortcuts/chord";
import { SHORTCUTS_CONFIG } from "@/modules/shortcuts/config";
import { shortcutsActions } from "@/modules/shortcuts/reducer";
import { selectConflicts, selectKeymap } from "@/modules/shortcuts/selectors";
import { resolveShortcutViewStrings } from "@/modules/shortcuts/views/strings";
import styles from "@/modules/shortcuts/views/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/**
 * The pointer gesture of a command (`config.yaml` `gestures`).
 *
 * @param command - Command id.
 * @returns The gesture, or `undefined` when the command has none.
 */
const gestureOf = (command: string) =>
  SHORTCUTS_CONFIG.gestures.find((entry) => entry.command === command);
/** @returns The list view. */
export const ListView = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveShortcutViewStrings);
  const commandStrings = useStrings(resolveCommandStrings);
  const keymap = useAppSelector(selectKeymap);
  const conflicts = useAppSelector(selectConflicts);
  const [query, setQuery] = useState("");
  const [onlyModified, setOnlyModified] = useState(false);
  const [onlyConflicts, setOnlyConflicts] = useState(false);
  const [recording, setRecording] = useState<string | null>(null);
  const rows = keymap.filter((binding) => {
    const keys = [
      ...(binding.chord ? chordKeys(binding.chord) : []),
      ...(leaderKeysOf(binding.command, binding.leader) ?? []),
    ].join(" ");
    const text =
      `${commandStrings.titles[binding.command]} ${keys}`.toLowerCase();
    return (
      text.includes(query.toLowerCase()) &&
      (!onlyModified || binding.modified) &&
      (!onlyConflicts || conflicts.has(binding.command))
    );
  });
  const record = (command: string) => (event: KeyboardEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") return setRecording(null);
    const chord = chordFromEvent(event.nativeEvent);
    if (!chord) return;
    dispatch(shortcutsActions.SET_BINDING({ command, binding: { chord } }));
    setRecording(null);
  };
  return (
    <div className={styles.listView}>
      <div className={styles.listTools}>
        <input
          className={styles.search}
          value={query}
          placeholder={strings.list.search}
          aria-label={strings.list.search}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Button
          variant={"ghost"}
          size={"small"}
          active={onlyModified}
          aria-pressed={onlyModified}
          onClick={() => setOnlyModified(!onlyModified)}
        >
          {strings.list.modified}
        </Button>
        <Button
          variant={"ghost"}
          size={"small"}
          active={onlyConflicts}
          aria-pressed={onlyConflicts}
          onClick={() => setOnlyConflicts(!onlyConflicts)}
        >
          {strings.list.conflicts}
        </Button>
        <Button
          variant={"secondary"}
          size={"small"}
          onClick={() => dispatch(shortcutsActions.RESET_ALL())}
        >
          {strings.list.resetAll}
        </Button>
      </div>
      {rows.length === 0 ? (
        <p className={styles.caption}>{strings.list.noMatches}</p>
      ) : null}
      <ul className={styles.list}>
        {rows.map((binding) => (
          <li
            key={binding.command}
            className={classnames(styles.listRow, {
              [styles._conflict]: conflicts.has(binding.command),
            })}
            data-modified={binding.modified || undefined}
          >
            <span className={styles.listTitle}>
              <span className={"truncate"}>
                {commandStrings.titles[binding.command]}
              </span>
              <span className={`${styles.caption} truncate`}>
                {
                  commandStrings.areas[
                    COMMANDS.find((command) => command.id === binding.command)
                      ?.area ?? "general"
                  ]
                }
                {gestureOf(binding.command)
                  ? ` · ${commandStrings.gesture.replace("{modifier}", gestureOf(binding.command)!.modifier)}`
                  : ""}
                {conflicts.has(binding.command)
                  ? ` · ${conflicts
                      .get(binding.command)
                      ?.map((id) => commandStrings.short[id])
                      .join(", ")}`
                  : ""}
              </span>
            </span>
            <span className={styles.rowEdit}>
              <Button
                variant={"icon"}
                size={COMPACT}
                Icon={LuCircleDot}
                data-hint={strings.list.record}
                aria-label={strings.list.record}
                onClick={() => setRecording(binding.command)}
              />
              <Button
                variant={"icon"}
                size={COMPACT}
                Icon={LuX}
                disabled={!binding.chord}
                data-hint={strings.list.clear}
                aria-label={strings.list.clear}
                onClick={() =>
                  dispatch(
                    shortcutsActions.SET_BINDING({
                      command: binding.command,
                      binding: { chord: null },
                    }),
                  )
                }
              />
            </span>
            <span className={styles.keysCell}>
              {recording === binding.command ? (
                <span
                  className={`${styles.recorder} mono`}
                  tabIndex={0}
                  data-shortcut-recorder
                  ref={(element) => element?.focus()}
                  onKeyDown={record(binding.command)}
                  onBlur={() => setRecording(null)}
                  data-hint={strings.list.recordHint}
                >
                  {strings.list.recording}
                </span>
              ) : (
                <KeyBadge
                  keys={binding.chord ? chordKeys(binding.chord) : []}
                />
              )}
            </span>
            <span className={styles.keysCell}>
              <KeyBadge
                keys={leaderKeysOf(binding.command, binding.leader) ?? []}
              />
            </span>
            <span className={styles.rowActions}>
              <Button
                variant={"icon"}
                size={COMPACT}
                Icon={LuRotateCcw}
                disabled={!binding.modified}
                data-hint={strings.list.reset}
                aria-label={strings.list.reset}
                onClick={() =>
                  dispatch(shortcutsActions.RESET_BINDINGS([binding.command]))
                }
              />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default ListView;
