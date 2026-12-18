/**
 * UI strings: locale blocks of a `strings.yaml`, resolved for the active locale.
 *
 * A subject keeps its strings in one `strings.yaml` with one block per locale (`en:` first). The
 * project-wide locale list comes from `config/app.yaml`; the first locale is the fallback. A key
 * missing in the active block falls back to the default block, and a key missing everywhere renders
 * as its own name, so a gap is visible on screen instead of blank.
 *
 * A count is said with plural forms: `{count, plural, one {# change} other {# changes}}` picks the
 * form of the locale's plural rule for the value of `count`, and `#` stands for the value; an exact
 * form (`=0 {nothing}`) wins over the rule for its value. The forms a locale must give come from
 * `config/app.yaml` (`pluralForms`); a string of that locale missing one, or holding a plural block
 * that cannot be read, stops the load with the file and key.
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
 * Wraps a block so a missing key falls back to the default block, then to the key's own name. `in`
 * answers whether either block holds the key, so an optional string can be told from a missing one.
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
    has: (target, key) =>
      Reflect.has(target, key) || Reflect.has(fallback, key),
  });

/** What a plural form may be named: a plural category, or an exact value (`=0`). */
const PLURAL_CATEGORIES = "zero|one|two|few|many|other|=\\d+";

/** A plural block: `{name, plural, one {...} other {...}}` (forms hold no braces). */
const PLURAL_BLOCK = new RegExp(
  `\\{(\\w+), plural,((?:\\s*(?:${PLURAL_CATEGORIES}) \\{[^{}]*\\})+)\\s*\\}`,
  "g",
);

/** The start of any plural block, read or not. */
const PLURAL_START = /\{\w+, plural,/g;

/** One form of a plural block. */
const PLURAL_FORM = new RegExp(`(${PLURAL_CATEGORIES}) \\{([^{}]*)\\}`, "g");

/** Plural rules by locale, made once each. */
const pluralRules = new Map<UiLocale, Intl.PluralRules>();

/**
 * @param body - The forms of one plural block.
 * @returns The forms by category.
 */
const pluralForms = (body: string): Record<string, string> =>
  Object.fromEntries(
    [...body.matchAll(PLURAL_FORM)].map(([, category, text]) => [
      category,
      text,
    ]),
  );

/**
 * Replaces each plural block by its form for the value, `#` becoming the value's placeholder.
 *
 * @param template - Text with plural blocks and placeholders.
 * @param values - Values by placeholder name; a block whose value is missing stays as written.
 * @param locale - Locale whose plural rules pick the form.
 * @returns The text with plain placeholders only.
 * @throws Error when a block has neither the picked form nor `other`.
 */
const expandPlurals = (
  template: string,
  values: Record<string, string | number>,
  locale: UiLocale,
): string =>
  template.replace(PLURAL_BLOCK, (block, name: string, body: string) => {
    if (!(name in values)) return block;
    let rules = pluralRules.get(locale);
    if (!rules) {
      rules = new Intl.PluralRules(locale);
      pluralRules.set(locale, rules);
    }
    const forms = pluralForms(body);
    const value = Number(values[name]);
    const category = rules.select(value);
    const form = forms[`=${value}`] ?? forms[category] ?? forms.other;
    if (form === undefined)
      throw new Error(
        `Plural of {${name}} has no "${category}" or "other" form: ${template}`,
      );
    return form.replace(/#/g, `{${name}}`);
  });

/**
 * Checks every plural block of a locale's block gives the forms the locale needs.
 *
 * @param block - The locale's block.
 * @param locale - The locale.
 * @param path - Key path so far, for the message.
 * @param fileName - File name, for the message.
 * @throws Error naming the file, the key and the missing forms, or a plural block that cannot be
 *   read (it would show as written).
 */
const checkPluralForms = (
  block: Dictionary,
  locale: UiLocale,
  path: string,
  fileName: string,
): void => {
  const needed = APP_CONFIG.pluralForms[locale] ?? [];
  for (const [key, value] of Object.entries(block)) {
    const where = path ? `${path}.${key}` : key;
    if (isDictionary(value)) {
      checkPluralForms(value, locale, where, fileName);
      continue;
    }
    if (typeof value !== "string") continue;
    const blocks = [...value.matchAll(PLURAL_BLOCK)];
    if (blocks.length !== [...value.matchAll(PLURAL_START)].length)
      throw new Error(
        `Strings file ${fileName}: ${locale}.${where} holds a plural block that cannot be read: ${value}`,
      );
    for (const [, , body] of blocks) {
      const forms = pluralForms(body);
      const missing = needed.filter((category) => !(category in forms));
      if (missing.length)
        throw new Error(
          `Strings file ${fileName}: ${locale}.${where} lacks the plural forms ${missing.join(", ")}`,
        );
    }
  }
};

/**
 * Validates a parsed `strings.yaml` and returns a resolver per locale.
 *
 * @param source - The parsed file: `{ en: {...}, <locale>: {...} }`.
 * @param fileName - File name for the error message.
 * @returns `(locale) => strings` typed as `TStrings`; an unknown locale resolves to the default block.
 * @throws Error when the file has no default-locale block, a block is not a mapping, or a plural
 *   string lacks a form its locale needs.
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
  for (const locale of UI_LOCALES)
    if (isDictionary(source[locale]))
      checkPluralForms(source[locale] as Dictionary, locale, "", fileName);
  return (locale) => {
    const block = source[locale];
    return withFallback(
      isDictionary(block) ? block : {},
      defaultBlock,
    ) as TStrings;
  };
};

/**
 * Fills `{name}` placeholders of a string, after picking the form of each plural block.
 *
 * @param template - Text with `{placeholder}` marks and `{name, plural, ...}` blocks.
 * @param values - Values by placeholder name; a missing one leaves its mark in place.
 * @param locale - Locale whose plural rules pick the forms; the default locale when omitted.
 * @returns The filled text.
 * @throws Error when a plural block has neither the picked form nor `other`.
 */
export const formatUiString = (
  template: string,
  values: Record<string, string | number>,
  locale: UiLocale = DEFAULT_LOCALE,
): string =>
  expandPlurals(template, values, locale).replace(
    /\{(\w+)\}/g,
    (mark, name: string) => (name in values ? String(values[name]) : mark),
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
 * @param template - Text with `{placeholder}` marks and `{name, plural, ...}` blocks.
 * @param values - Values by placeholder name; a missing one leaves its mark in place as text.
 * @param locale - Locale whose plural rules pick the forms; the default locale when omitted.
 * @returns The runs in order, empty runs left out.
 */
export const formatUiParts = (
  template: string,
  values: Record<string, string | number>,
  locale: UiLocale = DEFAULT_LOCALE,
): UiStringPart[] =>
  expandPlurals(template, values, locale)
    .split(/(\{\w+\})/)
    .map((run) => {
      const name = /^\{(\w+)\}$/.exec(run)?.[1];
      return name && name in values
        ? { text: String(values[name]), value: true }
        : { text: run, value: false };
    })
    .filter((part) => part.text !== "");
