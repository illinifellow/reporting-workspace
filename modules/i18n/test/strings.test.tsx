/**
 * @jest-environment node
 */
/**
 * Strings: a missing key falls back to the default locale and then to its own name, placeholders
 * fill by name, and the language switch stays hidden while one locale ships. Breaks if a gap renders
 * blank or the switch appears with nothing to switch to.
 */
import { renderToStaticMarkup } from "react-dom/server";
import {
  defineStrings,
  formatUiParts,
  formatUiString,
  LanguageSwitch,
  UI_LOCALES,
} from "@/modules/i18n";

describe("i18n", () => {
  const resolve = defineStrings<{
    title: string;
    nested: { label: string; missing: string };
  }>(
    {
      en: { title: "Title", nested: { label: "Label" } },
      fr: { title: "Titre" },
    },
    "test.yaml",
  );

  it("falls back to the default block, then to the key name", () => {
    expect(resolve("fr").title).toBe("Titre");
    expect(resolve("fr").nested.label).toBe("Label");
    expect(resolve("en").nested.missing).toBe("missing");
    expect(resolve("xx").title).toBe("Title");
  });

  it("refuses a file without the default block", () => {
    expect(() => defineStrings({ fr: {} }, "broken.yaml")).toThrow(
      /broken.yaml/,
    );
  });

  it("fills placeholders by name and leaves unknown ones", () => {
    expect(formatUiString("Wait {seconds} s {unit}", { seconds: 5 })).toBe(
      "Wait 5 s {unit}",
    );
  });

  /** One and many take their own forms, and `#` is the number; a "1 changes" breaks this. */
  it("picks the plural form for the count", () => {
    const template =
      "{count, plural, one {# change is} other {# changes are}} waiting";
    expect(formatUiString(template, { count: 1 })).toBe("1 change is waiting");
    expect(formatUiString(template, { count: 3 })).toBe(
      "3 changes are waiting",
    );
    expect(formatUiString(template, { count: 0 })).toBe(
      "0 changes are waiting",
    );
  });

  /** The number stays a value run, so it keeps its own face beside the words. */
  it("keeps the count a value run inside a plural form", () => {
    expect(
      formatUiParts("{reads, plural, one {# case} other {# cases}}", {
        reads: 2,
      }),
    ).toEqual([
      { text: "2", value: true },
      { text: " cases", value: false },
    ]);
  });

  /** An exact form names its own value ("nothing to change" for 0), the rule picks the rest. */
  it("picks an exact plural form before the rule", () => {
    const template =
      "Review done · {count, plural, =0 {nothing to change} one {# check} other {# checks}}";
    expect(formatUiString(template, { count: 0 })).toBe(
      "Review done · nothing to change",
    );
    expect(formatUiString(template, { count: 1 })).toBe(
      "Review done · 1 check",
    );
    expect(formatUiString(template, { count: 3 })).toBe(
      "Review done · 3 checks",
    );
  });

  /** A plural block the reader cannot read would show on screen as written: the load stops. */
  it("refuses a plural block it cannot read", () => {
    expect(() =>
      defineStrings(
        {
          en: { waiting: "{count, plural, one {# {kind}} other {# changes}}" },
        },
        "unreadable.yaml",
      ),
    ).toThrow(
      /unreadable.yaml: en.waiting holds a plural block that cannot be read/,
    );
  });

  /** A locale's string missing a form its rules need stops the load, naming file and key. */
  it("refuses a plural string without the forms the locale needs", () => {
    expect(() =>
      defineStrings(
        { en: { waiting: "{count, plural, other {# changes}}" } },
        "plural.yaml",
      ),
    ).toThrow(/plural.yaml: en.waiting lacks the plural forms one/);
  });

  it("renders no language switch while a single locale ships", () => {
    expect(UI_LOCALES).toEqual(["en"]);
    expect(renderToStaticMarkup(<LanguageSwitch label={"Language"} />)).toBe(
      "",
    );
  });
});
