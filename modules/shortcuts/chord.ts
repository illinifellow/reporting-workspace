/**
 * Chords: reading a key event as a chord string, and showing a chord as key caps.
 *
 * A chord is the held modifiers then the physical key's `code`, joined by `+`, in a fixed order
 * (`Mod`, `Ctrl`, `Alt`, `Shift`): `Mod+Shift+KeyK`. `Mod` is ⌘ on macOS and Ctrl elsewhere,
 * so one binding serves both; on macOS a held Ctrl is its own `Ctrl`. Physical codes keep a
 * binding on the same key whatever the keyboard layout types.
 */

/** Whether the platform is macOS-like (⌘ is the main modifier). */
export const isMacPlatform = (): boolean =>
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** The parts of a key event a chord reads. */
export interface ChordEvent {
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** Codes of modifier keys themselves; pressing one alone is no chord. */
const MODIFIER_CODES = new Set([
  "MetaLeft",
  "MetaRight",
  "ControlLeft",
  "ControlRight",
  "AltLeft",
  "AltRight",
  "ShiftLeft",
  "ShiftRight",
]);

/**
 * Reads a key event as a chord.
 *
 * @param event - The key event (or its chord parts).
 * @param mac - Whether ⌘ is the main modifier.
 * @returns The chord, or `null` for a lone modifier.
 */
export const chordFromEvent = (
  event: ChordEvent,
  mac: boolean = isMacPlatform(),
): string | null => {
  if (MODIFIER_CODES.has(event.code) || !event.code) return null;
  const parts: string[] = [];
  if (mac ? event.metaKey : event.ctrlKey) parts.push("Mod");
  if (mac && event.ctrlKey) parts.push("Ctrl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  parts.push(event.code);
  return parts.join("+");
};

/** Key cap labels of codes that are not a letter or a digit. */
const CODE_LABELS: Readonly<Record<string, string>> = {
  ArrowDown: "↓",
  ArrowUp: "↑",
  ArrowLeft: "←",
  ArrowRight: "→",
  Enter: "↵",
  Escape: "Esc",
  Space: "Space",
  Backspace: "⌫",
  Tab: "Tab",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
  Semicolon: ";",
  Quote: "'",
  Backquote: "`",
};

/**
 * The key cap label of one code.
 *
 * @param code - A `KeyboardEvent.code`.
 * @returns `K` for `KeyK`, `1` for `Digit1`, a glyph for named keys, else the code.
 */
export const codeLabel = (code: string): string => {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  return CODE_LABELS[code] ?? code;
};

/**
 * Splits a chord into key caps for display.
 *
 * @param chord - A chord string.
 * @param mac - Whether ⌘ is the main modifier.
 * @returns Key cap labels, modifiers first.
 */
export const chordKeys = (
  chord: string,
  mac: boolean = isMacPlatform(),
): string[] =>
  chord.split("+").map((part) => {
    if (part === "Mod") return mac ? "⌘" : "Ctrl";
    if (part === "Ctrl") return mac ? "⌃" : "Ctrl";
    if (part === "Alt") return mac ? "⌥" : "Alt";
    if (part === "Shift") return mac ? "⇧" : "Shift";
    return codeLabel(part);
  });

/**
 * Whether the focus is in a place that types text, where single keys belong to the text.
 *
 * @param target - The event target.
 * @returns True inside inputs, text areas, selects and editable content.
 */
export const isTextTarget = (target: EventTarget | null): boolean => {
  if (!target || typeof (target as HTMLElement).tagName !== "string")
    return false;
  const element = target as HTMLElement;
  const tag = element.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    element.isContentEditable
  );
};
