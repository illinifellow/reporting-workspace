/**
 * Language switch: a select of the shipped UI locales.
 *
 * Renders nothing while the project ships a single locale, so adding a locale to `config/app.yaml`
 * makes it appear with no other change.
 */
import { UI_LOCALES } from "@/modules/i18n/strings";
import { useLocale } from "@/modules/i18n/context";

/**
 * @param props.label - Accessible label of the select, from the consumer's strings.
 * @returns The select, or `null` with one locale.
 */
export const LanguageSwitch = ({ label }: { label: string }) => {
  const { locale, setLocale } = useLocale();
  if (UI_LOCALES.length < 2) return null;
  return (
    <select
      aria-label={label}
      value={locale}
      onChange={(event) => setLocale(event.target.value)}
    >
      {UI_LOCALES.map((code) => (
        <option key={code} value={code}>
          {code.toUpperCase()}
        </option>
      ))}
    </select>
  );
};
