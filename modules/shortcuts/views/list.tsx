/**
 * List view: every command with its chord and leader keys, a search over titles and keys, and
 * the filters "Modified" and "Conflicts". A row records a new chord in place (the next keys
 * pressed; Escape cancels), clears it, or resets the command to its default.
 */
import classnames from "classnames";
import { useState, type KeyboardEvent } from "react";
import Button from "@/components/button";
import { KeyBadge } from "@/components/keyBadge";
import { COMMANDS } from "@/modules/command/catalog";
import { leaderKeysOf } from "@/modules/command/useCommand";
import { resolveCommandStrings } from "@/modules/command/strings";
import { useStrings } from "@/modules/i18n";
import { chordFromEvent, chordKeys } from "@/modules/shortcuts/chord";
import { shortcutsActions } from "@/modules/shortcuts/reducer";
import { selectConflicts, selectKeymap } from "@/modules/shortcuts/selectors";
import { resolveShortcutViewStrings } from "@/modules/shortcuts/views/strings";
import styles from "@/modules/shortcuts/views/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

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
                {conflicts.has(binding.command)
                  ? ` · ${conflicts
                      .get(binding.command)
                      ?.map((id) => commandStrings.short[id])
                      .join(", ")}`
                  : ""}
              </span>
            </span>
            {recording === binding.command ? (
              <span
                className={`${styles.recorder} mono`}
                tabIndex={0}
                data-shortcut-recorder
                ref={(element) => element?.focus()}
                onKeyDown={record(binding.command)}
                onBlur={() => setRecording(null)}
                title={strings.list.recordHint}
              >
                {strings.list.recording}
              </span>
            ) : (
              <KeyBadge keys={binding.chord ? chordKeys(binding.chord) : []} />
            )}
            <KeyBadge
              keys={leaderKeysOf(binding.command, binding.leader) ?? []}
            />
            <span className={styles.rowActions}>
              <Button
                variant={"ghost"}
                size={"small"}
                onClick={() => setRecording(binding.command)}
              >
                {strings.list.record}
              </Button>
              <Button
                variant={"ghost"}
                size={"small"}
                disabled={!binding.chord}
                onClick={() =>
                  dispatch(
                    shortcutsActions.SET_BINDING({
                      command: binding.command,
                      binding: { chord: null },
                    }),
                  )
                }
              >
                {strings.list.clear}
              </Button>
              <Button
                variant={"ghost"}
                size={"small"}
                disabled={!binding.modified}
                onClick={() =>
                  dispatch(shortcutsActions.RESET_BINDINGS([binding.command]))
                }
              >
                {strings.list.reset}
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default ListView;
