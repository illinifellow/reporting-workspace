/**
 * UI strings: locale blocks of a `strings.yaml`, resolved for the active locale.
 *
 * A subject keeps its strings in one `strings.yaml` with one block per locale (`en:` first). The
 * project-wide locale list comes from `config/app.yaml`; the first locale is the fallback. A key
 * missing in the active block falls back to the default block, and a key missing everywhere renders
 * as its own name, so a gap is visible on screen instead of blank.
 */
import { APP_CONFIG } from "@/config";

/** A UI locale code from the project-wide list. */
export type UiLocale = string;

/** Every UI locale the product ships, default first. */
export const UI_LOCALES: readonly UiLocale[] = APP_CONFIG.locales;

/** The default and fallback locale. */
export const DEFAULT_LOCALE: UiLocale = UI_LOCALES[0];

/** A nested dictionary of one locale block. */
type Dictionary = Record<string, unknown>;

const isDictionary = (value: unknown): value is Dictionary =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Wraps a block so a missing key falls back to the default block, then to the key's own name.
 *
 * @param active - Block of the active locale (may be empty).
 * @param fallback - Block of the default locale.
 * @returns A read-only view with fallbacks at every depth.
 */
const withFallback = (active: Dictionary, fallback: Dictionary): Dictionary =>
  new Proxy(active, {
    get: (target, key) => {
      if (typeof key !== "string") return Reflect.get(target, key);
      const own = Reflect.get(target, key);
      const spare = Reflect.get(fallback, key);
      if (isDictionary(own) || isDictionary(spare))
        return withFallback(
          isDictionary(own) ? own : {},
          isDictionary(spare) ? spare : {},
        );
      return own ?? spare ?? key;
    },
  });

/**
 * Validates a parsed `strings.yaml` and returns a resolver per locale.
 *
 * @param source - The parsed file: `{ en: {...}, <locale>: {...} }`.
 * @param fileName - File name for the error message.
 * @returns `(locale) => strings` typed as `TStrings`; an unknown locale resolves to the default block.
 * @throws Error when the file has no default-locale block or a block is not a mapping.
 */
export const defineStrings = <TStrings extends object>(
  source: unknown,
  fileName: string,
): ((locale: UiLocale) => TStrings) => {
  if (!isDictionary(source) || !isDictionary(source[DEFAULT_LOCALE]))
    throw new Error(
      `Strings file ${fileName} has no "${DEFAULT_LOCALE}:" block`,
    );
  const defaultBlock = source[DEFAULT_LOCALE] as Dictionary;
  return (locale) => {
    const block = source[locale];
    return withFallback(
      isDictionary(block) ? block : {},
      defaultBlock,
    ) as TStrings;
  };
};

/**
 * Fills `{name}` placeholders of a string.
 *
 * @param template - Text with `{placeholder}` marks.
 * @param values - Values by placeholder name; a missing one leaves its mark in place.
 * @returns The filled text.
 */
export const formatUiString = (
  template: string,
  values: Record<string, string | number>,
): string =>
  template.replace(/\{(\w+)\}/g, (mark, name: string) =>
    name in values ? String(values[name]) : mark,
  );

/** One run of a filled string: template text, or a value that stood in a placeholder. */
export interface UiStringPart {
  text: string;
  /** Whether the run is a value (set apart, for instance in the mono face). */
  value: boolean;
}

/**
 * Fills `{name}` placeholders like {@link formatUiString}, keeping the runs apart, so a caller can
 * set the values (numbers, dates, times) in their own face beside the template's words.
 *
 * @param template - Text with `{placeholder}` marks.
 * @param values - Values by placeholder name; a missing one leaves its mark in place as text.
 * @returns The runs in order, empty runs left out.
 */
export const formatUiParts = (
  template: string,
  values: Record<string, string | number>,
): UiStringPart[] =>
  template
    .split(/(\{\w+\})/)
    .map((run) => {
      const name = /^\{(\w+)\}$/.exec(run)?.[1];
      return name && name in values
        ? { text: String(values[name]), value: true }
        : { text: run, value: false };
    })
    .filter((part) => part.text !== "");
