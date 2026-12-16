/**
 * Public surface of the i18n module: locale list, string resolution, locale context, switch.
 */
export {
  DEFAULT_LOCALE,
  defineStrings,
  formatUiParts,
  formatUiString,
  UI_LOCALES,
  type UiStringPart,
  type UiLocale,
} from "@/modules/i18n/strings";
export { LocaleProvider, useLocale, useStrings } from "@/modules/i18n/context";
export { LanguageSwitch } from "@/modules/i18n/switch";
export { ValueText } from "@/modules/i18n/valuetext";
