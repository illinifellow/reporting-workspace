/**
 * Keyboard view: a drawn keyboard, one modifier layer at a time. Each key shows the short name
 * of the command it fires on this layer and that command's area letter (never colour alone);
 * free keys are dimmed. A key opens its details beside the keyboard: assign a command, remove
 * the binding, and see a conflict with the choice of which command keeps the key.
 */
import classnames from "classnames";
import { useMemo, useState } from "react";
import Button from "@/components/button";
import { KeyBadge } from "@/components/keyBadge";
import { Select } from "@/components/select";
import { COMMANDS, findCommand } from "@/modules/command/catalog";
import { resolveCommandStrings } from "@/modules/command/strings";
import { formatUiString, useStrings } from "@/modules/i18n";
import { chordKeys, codeLabel, isMacPlatform } from "@/modules/shortcuts/chord";
import { areaLetter, isReservedChord } from "@/modules/shortcuts/keymap";
import { shortcutsActions } from "@/modules/shortcuts/reducer";
import { selectConflicts, selectKeymap } from "@/modules/shortcuts/selectors";
import { resolveShortcutViewStrings } from "@/modules/shortcuts/views/strings";
import styles from "@/modules/shortcuts/views/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** The drawn keyboard: rows of key codes. */
export const KEYBOARD_ROWS: readonly (readonly string[])[] = [
  [
    "Backquote",
    "Digit1",
    "Digit2",
    "Digit3",
    "Digit4",
    "Digit5",
    "Digit6",
    "Digit7",
    "Digit8",
    "Digit9",
    "Digit0",
    "Minus",
    "Equal",
    "Backspace",
  ],
  [
    "Tab",
    "KeyQ",
    "KeyW",
    "KeyE",
    "KeyR",
    "KeyT",
    "KeyY",
    "KeyU",
    "KeyI",
    "KeyO",
    "KeyP",
    "BracketLeft",
    "BracketRight",
    "Backslash",
  ],
  [
    "Escape",
    "KeyA",
    "KeyS",
    "KeyD",
    "KeyF",
    "KeyG",
    "KeyH",
    "KeyJ",
    "KeyK",
    "KeyL",
    "Semicolon",
    "Quote",
    "Enter",
  ],
  [
    "KeyZ",
    "KeyX",
    "KeyC",
    "KeyV",
    "KeyB",
    "KeyN",
    "KeyM",
    "Comma",
    "Period",
    "Slash",
    "ArrowUp",
  ],
  ["Space", "ArrowLeft", "ArrowDown", "ArrowRight"],
];

/** Modifier toggles, in chord order. */
const MODIFIERS = ["Mod", "Ctrl", "Alt", "Shift"] as const;

/**
 * The chord of a key on a modifier layer.
 *
 * @param modifiers - Held modifiers.
 * @param code - Key code.
 * @returns The chord string.
 */
export const layerChord = (modifiers: readonly string[], code: string) =>
  [...MODIFIERS.filter((modifier) => modifiers.includes(modifier)), code].join(
    "+",
  );

/** @returns The keyboard view. */
export const KeyboardView = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveShortcutViewStrings);
  const commandStrings = useStrings(resolveCommandStrings);
  const keymap = useAppSelector(selectKeymap);
  const conflicts = useAppSelector(selectConflicts);
  const mac = isMacPlatform();
  const [modifiers, setModifiers] = useState<string[]>(["Mod"]);
  const [selected, setSelected] = useState<string | null>(null);
  const byChord = useMemo(() => {
    const map = new Map<string, string[]>();
    keymap.forEach((binding) => {
      if (binding.chord)
        map.set(binding.chord, [
          ...(map.get(binding.chord) ?? []),
          binding.command,
        ]);
    });
    return map;
  }, [keymap]);
  const allCodes = KEYBOARD_ROWS.flat();
  const used = allCodes.filter((code) =>
    byChord.has(layerChord(modifiers, code)),
  ).length;
  const selectedChord = selected ? layerChord(modifiers, selected) : null;
  const selectedCommands = selectedChord
    ? (byChord.get(selectedChord) ?? [])
    : [];
  const shown = MODIFIERS.filter((modifier) => mac || modifier !== "Ctrl");
  return (
    <div className={styles.keyboardView}>
      <div className={styles.keyboardColumn}>
        <div className={styles.modifiers}>
          <span className={styles.caption}>{strings.modifiers}</span>
          {shown.map((modifier) => (
            <Button
              key={modifier}
              variant={"ghost"}
              size={"small"}
              active={modifiers.includes(modifier)}
              aria-pressed={modifiers.includes(modifier)}
              className={classnames(styles.modifier, {
                [styles._on]: modifiers.includes(modifier),
              })}
              onClick={() =>
                setModifiers((held) =>
                  held.includes(modifier)
                    ? held.filter((item) => item !== modifier)
                    : [...held, modifier],
                )
              }
            >
              {chordKeys(modifier, mac)[0]}
            </Button>
          ))}
        </div>
        <div className={styles.keyboard} role={"grid"}>
          {KEYBOARD_ROWS.map((row, rowIndex) => (
            <div key={rowIndex} className={styles.keyRow} role={"row"}>
              {row.map((code) => {
                const chord = layerChord(modifiers, code);
                const ids = byChord.get(chord) ?? [];
                const command = ids[0] ? findCommand(ids[0]) : undefined;
                const letter = command ? areaLetter(command.area) : null;
                const clash =
                  ids.length > 1 || (ids[0] && conflicts.has(ids[0]));
                return (
                  <button
                    key={code}
                    type={"button"}
                    role={"gridcell"}
                    data-code={code}
                    className={classnames(styles.key, {
                      [styles._free]: !command,
                      [styles._selected]: selected === code,
                      [styles._conflict]: clash,
                      [styles._reserved]: isReservedChord(chord, mac),
                    })}
                    title={
                      command ? commandStrings.titles[command.id] : strings.free
                    }
                    onClick={() => setSelected(code)}
                  >
                    <span className={`${styles.keyCap} mono`}>
                      {codeLabel(code)}
                    </span>
                    {letter ? (
                      <span className={`${styles.keyArea} mono`}>{letter}</span>
                    ) : null}
                    {command ? (
                      <span className={`${styles.keyName} clamp2`}>
                        {commandStrings.short[command.id]}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className={styles.footer}>
          <span className={styles.caption}>
            {formatUiString(strings.usage, { used, total: allCodes.length })}
          </span>
          <Button
            variant={"secondary"}
            size={"small"}
            onClick={() =>
              dispatch(
                shortcutsActions.RESET_BINDINGS(
                  keymap
                    .filter(
                      (binding) =>
                        binding.chord !== null &&
                        binding.chord.split("+").slice(0, -1).join("+") ===
                          layerChord(modifiers, "").replace(/\+?$/, ""),
                    )
                    .map((binding) => binding.command),
                ),
              )
            }
          >
            {strings.resetLayer}
          </Button>
        </div>
      </div>
      {selected && selectedChord ? (
        <aside className={styles.details} aria-live={"polite"}>
          <KeyBadge keys={chordKeys(selectedChord, mac)} />
          {isReservedChord(selectedChord, mac) ? (
            <p className={styles.caption}>{strings.reserved}</p>
          ) : null}
          {selectedCommands.length === 0 ? (
            <p className={`${styles.caption} wrap`}>
              {strings.keyDetails.unbound}
            </p>
          ) : null}
          {selectedCommands.map((id) => (
            <div key={id} className={styles.detailCommand}>
              <p className={styles.detailTitle}>{commandStrings.titles[id]}</p>
              <Button
                variant={"ghost"}
                size={"small"}
                onClick={() =>
                  dispatch(
                    shortcutsActions.SET_BINDING({
                      command: id,
                      binding: { chord: null },
                    }),
                  )
                }
              >
                {strings.keyDetails.remove}
              </Button>
            </div>
          ))}
          {selectedCommands.length > 1 ? (
            <div className={`${styles.conflictBox} wrap`}>
              {formatUiString(strings.keyDetails.conflict, {
                other: commandStrings.titles[selectedCommands[1]],
              })}
              <div className={styles.conflictActions}>
                {selectedCommands.map((keep) => (
                  <Button
                    key={keep}
                    variant={"secondary"}
                    size={"small"}
                    onClick={() =>
                      selectedCommands
                        .filter((id) => id !== keep)
                        .forEach((id) =>
                          dispatch(
                            shortcutsActions.SET_BINDING({
                              command: id,
                              binding: { chord: null },
                            }),
                          ),
                        )
                    }
                  >
                    {formatUiString(strings.keyDetails.keep, {
                      command: commandStrings.short[keep],
                    })}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
          <Select
            value={""}
            label={strings.keyDetails.assign}
            options={[
              { value: "", label: strings.keyDetails.assignPlaceholder },
              ...COMMANDS.map((command) => ({
                value: command.id,
                label: commandStrings.titles[command.id],
              })),
            ]}
            onChange={(id) =>
              id &&
              dispatch(
                shortcutsActions.SET_BINDING({
                  command: id,
                  binding: { chord: selectedChord },
                }),
              )
            }
          />
        </aside>
      ) : null}
    </div>
  );
};

export default KeyboardView;
