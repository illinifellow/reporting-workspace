/**
 * The settings rows: one generic renderer for every section, walking `config.yaml` → `sections`.
 * A block is a heading over rows, or a named control drawn whole. A toggle binds a switch to a
 * boolean preference, a choice binds chips to a preference, a readout or an action draws a label
 * and description with a named control as its value. A block or row whose gate does not hold is
 * absent; a disabled section shows its reason once and every row inert.
 */
import FilterChips from "@/components/filterchips";
import { FieldLine } from "@/components/fieldline";
import { Switch } from "@/components/switch";
import { useStrings } from "@/modules/i18n";
import {
  SETTINGS_CONFIG,
  type SettingsBlock,
  type SettingsGate,
  type SettingsRow,
  type SettingsSectionConfig,
} from "@/modules/settings/config";
import { SETTINGS_CONTROLS } from "@/modules/settings/controls";
import { settingsActions } from "@/modules/settings/reducer";
import { selectPreferences } from "@/modules/settings/selectors";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import styles from "@/modules/settings/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** Preferences keyed by section and key, as the rows address them. */
type PreferenceTable = Record<string, Record<string, unknown>>;

/**
 * @param preferences - Current preferences.
 * @param path - `<section>.<key>`.
 * @returns The preference's value.
 */
const preferenceAt = (preferences: PreferenceTable, path: string) => {
  const [section, key] = path.split(".");
  return preferences[section][key];
};

/**
 * @param preferences - Current preferences.
 * @param gate - The row's gate; absent: always shown.
 * @returns Whether the row is shown.
 */
export const isShown = (preferences: PreferenceTable, gate?: SettingsGate) =>
  !gate || preferenceAt(preferences, gate.preference) === gate.equals;

/**
 * @param props.row - The row's config.
 * @param props.strings - The section's strings block.
 * @param props.disabledReason - Why the section is inert; absent: it works.
 * @returns The row.
 */
const Row = ({
  row,
  strings,
  disabledReason,
}: {
  row: SettingsRow;
  strings: Record<string, unknown>;
  disabledReason?: string;
}) => {
  const dispatch = useAppDispatch();
  const preferences = useAppSelector(selectPreferences) as PreferenceTable;
  const text = (key?: string) => (key ? String(strings[key] ?? "") : "");
  const set = (path: string, value: unknown) => {
    const [section, key] = path.split(".");
    dispatch(
      settingsActions.SET_PREFERENCE({ section, key, value } as Parameters<
        typeof settingsActions.SET_PREFERENCE
      >[0]),
    );
  };
  switch (row.kind) {
    case "toggle":
      return (
        <FieldLine name={text(row.label)} explanation={text(row.description)}>
          {(describedById) => (
            <Switch
              checked={preferenceAt(preferences, row.preference) === true}
              onChange={(next) => set(row.preference, next)}
              label={text(row.label)}
              describedById={describedById}
            />
          )}
        </FieldLine>
      );
    case "choice": {
      const options = Object.keys(
        (SETTINGS_CONFIG as unknown as Record<string, object>)[row.options],
      );
      const labels = strings[row.optionLabels] as Record<string, string>;
      return (
        <FieldLine name={text(row.label)} explanation={text(row.description)}>
          {() => (
            <FilterChips
              chips={options.map((option) => ({
                key: option,
                text: labels[option] ?? option,
                tone: "neutral",
                count: null,
              }))}
              selectedKeys={[String(preferenceAt(preferences, row.preference))]}
              onPick={(option) => set(row.preference, option)}
            />
          )}
        </FieldLine>
      );
    }
    case "readout":
    case "action": {
      const Control = row.control ? SETTINGS_CONTROLS[row.control] : null;
      return (
        <FieldLine name={text(row.label)} explanation={text(row.description)}>
          {(describedById) =>
            Control ? (
              <Control
                describedById={describedById}
                label={text(row.label)}
                argument={row.argument}
                disabledReason={disabledReason}
              />
            ) : null
          }
        </FieldLine>
      );
    }
  }
};

/**
 * @param props.block - The block's config.
 * @param props.strings - The section's strings block.
 * @param props.preferences - Current preferences, for the rows' gates.
 * @param props.disabledReason - Why the section is inert; absent: it works.
 * @returns The block: a named control drawn whole, or its heading and shown rows.
 */
const Block = ({
  block,
  strings,
  preferences,
  disabledReason,
}: {
  block: SettingsBlock;
  strings: Record<string, unknown>;
  preferences: PreferenceTable;
  disabledReason?: string;
}) => {
  if ("from" in block) {
    const Control = SETTINGS_CONTROLS[block.from];
    return <Control label={""} disabledReason={disabledReason} />;
  }
  return (
    <>
      {block.heading ? (
        <h3 className={styles.subheading}>
          {String(strings[block.heading] ?? "")}
        </h3>
      ) : null}
      {block.rows.map((row, index) =>
        isShown(preferences, row.when) ? (
          <Row
            key={index}
            row={row}
            strings={strings}
            disabledReason={disabledReason}
          />
        ) : null,
      )}
    </>
  );
};

/**
 * @param props.section - The section's config.
 * @returns The section's blocks, in config order, gated blocks and rows absent.
 */
export const SectionRows = ({
  section,
}: {
  section: SettingsSectionConfig;
}) => {
  const strings = useStrings(resolveSettingsStrings) as unknown as Record<
    string,
    Record<string, unknown>
  >;
  const preferences = useAppSelector(selectPreferences) as PreferenceTable;
  const sectionStrings = strings[section.id] ?? {};
  const disabledReason = section.disabled
    ? String(sectionStrings[section.disabled] ?? "")
    : undefined;
  const blocks = section.blocks.map((block, index) =>
    isShown(preferences, block.when) ? (
      <Block
        key={index}
        block={block}
        strings={sectionStrings}
        preferences={preferences}
        disabledReason={disabledReason}
      />
    ) : null,
  );
  return disabledReason ? (
    <div className={styles.later} title={disabledReason}>
      <p className={`${styles.note} wrap`}>{disabledReason}</p>
      {blocks}
    </div>
  ) : (
    <>{blocks}</>
  );
};
