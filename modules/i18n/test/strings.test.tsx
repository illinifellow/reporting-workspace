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

  it("renders no language switch while a single locale ships", () => {
    expect(UI_LOCALES).toEqual(["en"]);
    expect(renderToStaticMarkup(<LanguageSwitch label={"Language"} />)).toBe(
      "",
    );
  });
});
