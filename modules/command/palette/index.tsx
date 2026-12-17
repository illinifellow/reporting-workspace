/**
 * The command palette: one field for every command, opened by ⌘K, the Search item of the side
 * bar or the welcome screen.
 *
 * Lists the catalogue grouped by area, filtered by every word typed (matched against the title,
 * the short name and the area). Each row shows the command's shortcut; an unavailable command
 * stays in the list, dimmed, with its reason. ↑ ↓ move, Enter runs the command (source
 * `palette`), Escape or a press outside closes; it fades out on the shared exit motion.
 */
import classnames from "classnames";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LuSearch } from "react-icons/lu";
import { KeyBadge } from "@/components/keyBadge";
import { usePresence } from "@/components/presence";
import { COMMANDS } from "@/modules/command/catalog";
import { leaderKeysOf } from "@/modules/command/useCommand";
import { commandActions } from "@/modules/command/reducer";
import {
  commandBlockOf,
  selectCommandContext,
  selectPaletteOpen,
} from "@/modules/command/selectors";
import { resolveCommandStrings } from "@/modules/command/strings";
import type { CommandIcon } from "@/modules/command/types";
import { defineStrings, useStrings } from "@/modules/i18n";
import { chordKeys } from "@/modules/shortcuts/chord";
import { selectKeymap } from "@/modules/shortcuts/selectors";
import rawStrings from "@/modules/command/palette/strings.yaml";
import styles from "@/modules/command/palette/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import Scroller from "@/components/scroller";

/** Palette copy. */
interface PaletteStrings {
  placeholder: string;
  noMatches: string;
  label: string;
  /** The keys that work here, under the list. */
  hint: string;
}

const resolvePaletteStrings = defineStrings<PaletteStrings>(
  rawStrings,
  "modules/command/palette/strings.yaml",
);

/** One row of the palette. */
export interface PaletteRow {
  id: string;
  title: string;
  area: string;
  keys: string[];
  reason: string | null;
  /** The command's own glyph, the same one its button shows; absent for commands without one. */
  icon?: CommandIcon;
}

/**
 * Filters rows by every word of a query.
 *
 * @param rows - All rows.
 * @param query - What was typed.
 * @returns Rows whose title or area holds every word, case-insensitive.
 */
export const filterRows = (rows: readonly PaletteRow[], query: string) => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    const haystack = `${row.title} ${row.area} ${row.id}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
};

/** @returns The palette, or nothing while closed. */
export const CommandPalette = () => {
  const dispatch = useAppDispatch();
  const open = useAppSelector(selectPaletteOpen);
  const context = useAppSelector(selectCommandContext);
  const keymap = useAppSelector(selectKeymap);
  const strings = useStrings(resolveCommandStrings);
  const copy = useStrings(resolvePaletteStrings);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const presence = usePresence<HTMLDivElement>(open);
  const rows = useMemo<PaletteRow[]>(
    () =>
      COMMANDS.filter((command) => command.palette !== false).map((command) => {
        const binding = keymap.find((entry) => entry.command === command.id);
        const reasonKey = commandBlockOf(command, context);
        return {
          id: command.id,
          title: strings.titles[command.id],
          area: strings.areas[command.area],
          keys: binding?.chord
            ? chordKeys(binding.chord)
            : (leaderKeysOf(command.id, binding?.leader ?? null) ?? []),
          reason: reasonKey ? strings.reasons[reasonKey] : null,
          icon: command.iconFor
            ? command.iconFor(context, undefined)
            : command.icon,
        };
      }),
    [keymap, context, strings],
  );
  const shown = useMemo(() => filterRows(rows, query), [rows, query]);
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setCursor(0);
    inputRef.current?.focus();
  }, [open]);
  if (!presence.mounted || typeof document === "undefined") return null;
  const close = () => dispatch(commandActions.SET_PALETTE_OPEN(false));
  const run = (row: PaletteRow | undefined) => {
    if (!row || row.reason) return;
    close();
    dispatch(commandActions.INVOKE({ id: row.id, source: "palette" }));
  };
  return createPortal(
    <div className={styles.scrim} onPointerDown={close} {...presence.exitProps}>
      <div
        ref={presence.ref}
        className={styles.palette}
        role={"dialog"}
        aria-label={copy.label}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <label className={styles.field}>
          <LuSearch className={styles.searchIcon} aria-hidden={"true"} />
          <input
            ref={inputRef}
            className={styles.input}
            value={query}
            placeholder={copy.placeholder}
            aria-label={copy.placeholder}
            onChange={(event) => {
              setQuery(event.target.value);
              setCursor(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setCursor((at) => Math.min(shown.length - 1, at + 1));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setCursor((at) => Math.max(0, at - 1));
              } else if (event.key === "Enter") {
                event.preventDefault();
                run(shown[cursor]);
              } else if (event.key === "Escape") {
                event.preventDefault();
                close();
              }
            }}
          />
        </label>
        <Scroller className={styles.list} casts>
          <ul className={styles.options} role={"listbox"}>
            {shown.length === 0 ? (
              <li className={styles.empty}>{copy.noMatches}</li>
            ) : null}
            {shown.map((row, index) => (
              <li
                key={row.id}
                role={"option"}
                aria-selected={index === cursor}
                aria-disabled={row.reason !== null || undefined}
                className={classnames(styles.row, {
                  [styles._current]: index === cursor,
                  [styles._disabled]: row.reason !== null,
                })}
                onPointerEnter={() => setCursor(index)}
                onClick={() => run(row)}
              >
                {row.icon ? (
                  <row.icon className={styles.rowIcon} aria-hidden={"true"} />
                ) : (
                  <span className={styles.rowIcon} aria-hidden={"true"} />
                )}
                <span className={styles.titleCell}>
                  <span className={"truncate"}>{row.title}</span>
                  <span className={`${styles.meta} truncate`}>
                    {row.reason ?? row.area}
                  </span>
                </span>
                <KeyBadge keys={row.keys} />
              </li>
            ))}
          </ul>
        </Scroller>
        <p className={styles.footer}>{copy.hint}</p>
      </div>
    </div>,
    document.body,
  );
};

export default CommandPalette;
