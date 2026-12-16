/**
 * A setting row whose control is an on/off switch bound to one boolean preference.
 */
import { SettingRow } from "@/components/settingRow";
import { Switch } from "@/components/switch";
import type { Preferences } from "@/modules/settings/config";
import { usePreference } from "@/modules/settings/usePreference";

/** Sections holding boolean preferences, and their boolean keys. */
type BooleanKey<Section extends keyof Preferences> = {
  [Key in keyof Preferences[Section]]: Preferences[Section][Key] extends boolean
    ? Key
    : never;
}[keyof Preferences[Section]];

/**
 * @param props.section - Preference section.
 * @param props.field - Boolean preference key.
 * @param props.label - Row label.
 * @param props.description - Row description.
 * @returns The row.
 */
export const ToggleRow = <Section extends keyof Preferences>({
  section,
  field,
  label,
  description,
}: {
  section: Section;
  field: BooleanKey<Section>;
  label: string;
  description: string;
}) => {
  const [value, set] = usePreference(section, field);
  return (
    <SettingRow label={label} description={description}>
      {(describedById) => (
        <Switch
          checked={value as boolean}
          onChange={(next) => set(next as Preferences[Section][typeof field])}
          label={label}
          describedById={describedById}
        />
      )}
    </SettingRow>
  );
};

export default ToggleRow;
