/**
 * The generic actions on the live screen map, as a pointer and a keyboard would do them: press a
 * control, set a value, scroll a region, move the focus, drag a seam, type into the focused field,
 * press a key chord.
 *
 * Each action finds its target again by id at the moment it runs, does what the browser does for a
 * person (a click, the native value setter and its `input`/`change` events, a key event), and says
 * why when it cannot (a reason key of the command copy). Controls named by an unsafe word
 * (`config.yaml` `unsafeWords`) are never pressed here: they act through their own commands.
 */
import { UIMAP_CONFIG } from "@/modules/uimap/config";
import {
  accessibleName,
  findControl,
  findRegion,
  findSeam,
} from "@/modules/uimap/snapshot";

/** One generic action. */
export type UiAction =
  | { kind: "activate"; id: string }
  | { kind: "setValue"; id: string; value: string | number | boolean }
  | {
      kind: "scroll";
      region?: string;
      area?: string;
      direction?: "up" | "down";
      amount?: "line" | "half" | "page" | number;
      to?: "top" | "bottom";
    }
  | { kind: "focus"; id: string }
  | { kind: "drag"; id: string; dx: number; dy: number }
  | { kind: "type"; text: string }
  | { kind: "key"; chord: string };

/** Unsafe words, lower case, matched as whole words of a name. */
const UNSAFE = UIMAP_CONFIG.unsafeWords.map(
  (word) =>
    new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"),
);

/**
 * @param element - A control.
 * @returns Whether its name holds an unsafe word.
 */
export const isUnsafe = (element: Element): boolean => {
  const name = accessibleName(element);
  return UNSAFE.some((pattern) => pattern.test(name));
};

/**
 * Why a control cannot be acted on now.
 *
 * @param id - Its id.
 * @param pressing - Whether the action presses or changes it (unsafe words count).
 * @returns `controlGone`, `controlDisabled`, `unsafeControl`, or `null` when it can.
 */
export const controlBlock = (id: string, pressing: boolean): string | null => {
  const found = findControl(id);
  if (!found) return "controlGone";
  const { element } = found;
  if (
    (element as HTMLButtonElement).disabled ||
    element.getAttribute("aria-disabled") === "true"
  )
    return "controlDisabled";
  return pressing && isUnsafe(element) ? "unsafeControl" : null;
};

/**
 * Sets a field's value through the native setter, so React's controlled inputs see it, and tells
 * the page as typing would.
 *
 * @param element - An input, textarea or select.
 * @param value - The new value.
 */
const setNativeValue = (
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
): void => {
  const prototype = Object.getPrototypeOf(element) as object;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(
    element,
    value,
  );
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
};

/**
 * @param value - A spoken value.
 * @returns Whether it means "on".
 */
const isOn = (value: string | number | boolean): boolean =>
  typeof value === "boolean"
    ? value
    : /^(on|true|yes|1|enable|enabled|show|shown)$/i.test(String(value).trim());

/**
 * Sets the value of a control.
 *
 * @param element - The control.
 * @param role - Its role.
 * @param value - The value.
 * @returns A reason key when the control takes no value, else `null`.
 */
const setValue = (
  element: Element,
  role: string,
  value: string | number | boolean,
): string | null => {
  if (["checkbox", "switch", "menuitemcheckbox", "radio"].includes(role)) {
    const input = element as HTMLInputElement;
    const checked =
      element.getAttribute("aria-checked") === "true" ||
      (input.type === "checkbox" || input.type === "radio"
        ? input.checked
        : false);
    if (checked !== isOn(value)) (element as HTMLElement).click();
    return null;
  }
  if (element.tagName === "SELECT") {
    const select = element as HTMLSelectElement;
    const wanted = String(value).toLowerCase();
    const option = [...select.options].find(
      (entry) =>
        entry.value.toLowerCase() === wanted ||
        (entry.textContent ?? "").trim().toLowerCase() === wanted,
    );
    if (!option) return "noSuchOption";
    setNativeValue(select, option.value);
    return null;
  }
  if (element.tagName === "INPUT" || element.tagName === "TEXTAREA") {
    (element as HTMLElement).focus();
    setNativeValue(element as HTMLInputElement, String(value));
    return null;
  }
  if (role === "combobox") {
    (element as HTMLElement).click();
    const wanted = String(value).trim().toLowerCase();
    const option = [
      ...element.ownerDocument.querySelectorAll(
        '[role="option"], [role="menuitemradio"]',
      ),
    ].find((entry) => accessibleName(entry).toLowerCase() === wanted);
    if (!option) return "noSuchOption";
    (option as HTMLElement).click();
    return null;
  }
  if ((element as HTMLElement).isContentEditable) {
    (element as HTMLElement).focus();
    element.ownerDocument.execCommand("selectAll");
    element.ownerDocument.execCommand("insertText", false, String(value));
    return null;
  }
  return "takesNoValue";
};

/**
 * Scrolls a region.
 *
 * @param element - The region.
 * @param action - Direction and amount, or an end.
 */
const scroll = (
  element: HTMLElement,
  action: Extract<UiAction, { kind: "scroll" }>,
): void => {
  if (action.to) {
    element.scrollTo({
      top: action.to === "top" ? 0 : element.scrollHeight,
      behavior: "smooth",
    });
    return;
  }
  const { linePx, page } = UIMAP_CONFIG.scroll;
  const amount = action.amount ?? "page";
  const pixels =
    amount === "line"
      ? linePx
      : amount === "half"
        ? (element.clientHeight * page) / 2
        : amount === "page"
          ? element.clientHeight * page
          : element.clientHeight * page * amount;
  element.scrollBy({
    top: action.direction === "up" ? -pixels : pixels,
    behavior: "smooth",
  });
};

/**
 * Drags an element by a distance with pointer events, in steps, as a hand would.
 *
 * @param element - The handle.
 * @param dx - Pixels right (negative: left).
 * @param dy - Pixels down (negative: up).
 */
const drag = (element: Element, dx: number, dy: number): void => {
  const rect = element.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const pointer = (type: string, clientX: number, clientY: number) =>
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX,
      clientY,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
      button: 0,
      buttons: type === "pointerup" ? 0 : 1,
    });
  element.dispatchEvent(pointer("pointerdown", x, y));
  const { steps } = UIMAP_CONFIG.drag;
  for (let step = 1; step <= steps; step += 1)
    element.dispatchEvent(
      pointer("pointermove", x + (dx * step) / steps, y + (dy * step) / steps),
    );
  element.dispatchEvent(pointer("pointerup", x + dx, y + dy));
};

/** Key names said in a chord, as `KeyboardEvent.key`. */
const KEY_NAMES: Readonly<Record<string, string>> = {
  esc: "Escape",
  escape: "Escape",
  enter: "Enter",
  return: "Enter",
  space: " ",
  tab: "Tab",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
  backspace: "Backspace",
  delete: "Delete",
};

/**
 * Presses a key chord on the focused element.
 *
 * @param chord - `Mod+K`, `Shift+ArrowDown`, `Escape` (`Mod` is ⌘ on a Mac, Ctrl elsewhere).
 * @returns `badChord` when no key is named, else `null`.
 */
const pressKey = (chord: string): string | null => {
  const parts = chord
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
  const keyPart = parts.at(-1);
  if (!keyPart) return "badChord";
  const modifiers = new Set(
    parts.slice(0, -1).map((part) => part.toLowerCase()),
  );
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const key =
    KEY_NAMES[keyPart.toLowerCase().replace(/^arrow/, "")] ??
    KEY_NAMES[keyPart.toLowerCase()] ??
    (keyPart.length === 1 ? keyPart.toLowerCase() : keyPart);
  const code =
    key.length === 1 && /[a-z]/i.test(key)
      ? `Key${key.toUpperCase()}`
      : key.length === 1 && /\d/.test(key)
        ? `Digit${key}`
        : key === " "
          ? "Space"
          : key;
  const init: KeyboardEventInit = {
    key,
    code,
    bubbles: true,
    cancelable: true,
    metaKey:
      modifiers.has("meta") ||
      modifiers.has("cmd") ||
      (mac && modifiers.has("mod")),
    ctrlKey: modifiers.has("ctrl") || (!mac && modifiers.has("mod")),
    shiftKey: modifiers.has("shift"),
    altKey: modifiers.has("alt") || modifiers.has("option"),
  };
  const target = document.activeElement ?? document.body;
  target.dispatchEvent(new KeyboardEvent("keydown", init));
  target.dispatchEvent(new KeyboardEvent("keyup", init));
  return null;
};

/**
 * Types text into the focused field or editable region, at its caret.
 *
 * @param text - The text.
 * @returns `nothingFocused` when no field has the focus, else `null`.
 */
const typeText = (text: string): string | null => {
  const target = document.activeElement as HTMLElement | null;
  if (!target || target === document.body) return "nothingFocused";
  if (target.isContentEditable) {
    document.execCommand("insertText", false, text);
    return null;
  }
  if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") {
    const field = target as HTMLInputElement;
    setNativeValue(field, `${field.value}${text}`);
    return null;
  }
  return "nothingFocused";
};

/**
 * Carries out one generic action.
 *
 * @param action - The action.
 * @returns `null` when it was done, else the reason key.
 */
export const performUiAction = (action: UiAction): string | null => {
  switch (action.kind) {
    case "activate": {
      const block = controlBlock(action.id, true);
      if (block) return block;
      const element = findControl(action.id)?.element as HTMLElement;
      element.scrollIntoView({ block: "nearest" });
      element.click();
      return null;
    }
    case "setValue": {
      const block = controlBlock(action.id, true);
      if (block) return block;
      const found = findControl(action.id);
      return found
        ? setValue(found.element, found.role, action.value)
        : "controlGone";
    }
    case "scroll": {
      const region = findRegion(action);
      if (!region) return "noSuchRegion";
      scroll(region, action);
      return null;
    }
    case "focus": {
      const found = findControl(action.id);
      if (!found) return "controlGone";
      (found.element as HTMLElement).focus();
      return null;
    }
    case "drag": {
      const element = findSeam(action.id) ?? findControl(action.id)?.element;
      if (!element) return "controlGone";
      drag(element, action.dx, action.dy);
      return null;
    }
    case "type":
      return typeText(action.text);
    case "key":
      return pressKey(action.chord);
  }
};
