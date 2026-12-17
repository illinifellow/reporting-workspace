/**
 * The settings rows: one generic renderer for every section, walking `config.yaml` → `sections`.
 * A block is a heading over rows, or a named control drawn whole. A toggle binds a switch to a
 * boolean preference, a choice binds chips to a preference, a readout or an action draws a label
 * and description with a named control as its value, a reset draws the Reset control of its scope.
 * A block or row whose `when` does not hold is absent (a named condition answered here, or a
 * preference's value); one whose `guard` the user's role fails stays, inert, saying why; a disabled
 * section shows its reason once and every row inert. A toggle or choice changed from its default
 * carries a mark before its label and a reset-to-default button in the actions column every row
 * reserves, so the controls of a section end on one line.
 */
import { LuRotateCcw } from "react-icons/lu";
import Button, { COMPACT } from "@/components/button";
import FilterChips from "@/components/filterchips";
import { FieldLine } from "@/components/fieldline";
import { Switch } from "@/components/switch";
import { useInvoke } from "@/modules/command/useCommand";
import { selectGuard } from "@/modules/guard";
import { useStrings } from "@/modules/i18n";
import { ResetControl } from "@/modules/settings/components/reset";
import {
  SETTINGS_CONFIG,
  type ConditionName,
  type SettingsBlock,
  type SettingsGate,
  type SettingsRow,
  type SettingsSectionConfig,
} from "@/modules/settings/config";
import { isSettable } from "@/modules/settings/commands";
import { SETTINGS_CONTROLS } from "@/modules/settings/controls";
import {
  settingsActions,
  type PreferenceSection,
} from "@/modules/settings/reducer";
import { selectPreferences } from "@/modules/settings/selectors";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import styles from "@/modules/settings/index.module.scss";
import { selectPoppedPanes } from "@/modules/workstation/selectors";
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

/** The named conditions a `when` may name, answered now. */
type Conditions = Readonly<Record<ConditionName, boolean>>;

/**
 * @param preferences - Current preferences.
 * @returns Every named condition of `CONDITION_NAMES` (`modules/settings/config.ts`).
 */
export const conditionsOf = (preferences: PreferenceTable): Conditions => ({
  multiviewer: preferences.viewer.multiviewer === true,
  singleViewer: preferences.viewer.multiviewer !== true,
  ownPriorLayout: preferences.viewer.useLayoutEverywhere !== true,
});

/**
 * @param preferences - Current preferences.
 * @param gate - The row's `when`; absent: always shown.
 * @returns Whether the row is shown: the named condition holds, or the preference has the value.
 */
export const isShown = (preferences: PreferenceTable, gate?: SettingsGate) =>
  !gate ||
  (typeof gate === "string"
    ? conditionsOf(preferences)[gate]
    : preferenceAt(preferences, gate.preference) === gate.equals);

/**
 * @param path - `<section>.<key>`.
 * @param value - The preference's value now.
 * @returns Whether it differs from its configured default.
 */
const isModified = (path: string, value: unknown) =>
  JSON.stringify(
    preferenceAt(SETTINGS_CONFIG.defaults as PreferenceTable, path),
  ) !== JSON.stringify(value);

/**
 * The reset to default of one preference, for a row's actions column: inert while the value is the
 * default or the row is inert.
 *
 * @param props.path - `<section>.<key>` of the preference.
 * @param props.label - The row's label, for the accessible name.
 * @param props.blockedReason - Why the row is inert; absent: it works.
 * @returns The icon button.
 */
const ToDefault = ({
  path,
  label,
  blockedReason,
}: {
  path: string;
  label: string;
  blockedReason?: string;
}) => {
  const dispatch = useAppDispatch();
  const preferences = useAppSelector(selectPreferences) as PreferenceTable;
  const resets = useStrings(resolveSettingsStrings).resets;
  const [section, key] = path.split(".");
  return (
    <Button
      variant={"icon"}
      size={COMPACT}
      Icon={LuRotateCcw}
      disabled={
        !isModified(path, preferenceAt(preferences, path)) ||
        Boolean(blockedReason)
      }
      title={resets.toDefault}
      aria-label={`${resets.toDefault}: ${label}`}
      onClick={() =>
        dispatch(
          settingsActions.RESET_PREFERENCES({
            section: section as PreferenceSection,
            keys: [key],
          }),
        )
      }
    />
  );
};

/**
 * @param path - `<section>.<key>` of a preference, or absent.
 * @returns Whether a row or block edits a preference, so its section carries an actions column.
 */
const editsPreference = (entry: SettingsRow | SettingsBlock): boolean =>
  "preference" in entry && Boolean(entry.preference);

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
  withActions,
}: {
  row: SettingsRow;
  strings: Record<string, unknown>;
  disabledReason?: string;
  withActions: boolean;
}) => {
  const dispatch = useAppDispatch();
  const preferences = useAppSelector(selectPreferences) as PreferenceTable;
  const guard = useAppSelector(selectGuard);
  const invoke = useInvoke();
  const popped = useAppSelector(selectPoppedPanes);
  const resets = useStrings(resolveSettingsStrings).resets;
  const text = (key?: string) => (key ? String(strings[key] ?? "") : "");
  const refused =
    row.guard && !guard(row.guard)
      ? text(`${row.label}NotAllowed`) || resets.notAllowed
      : undefined;
  const blockedReason = refused ?? disabledReason;
  /**
   * The row's actions column: the reset to default of the preference it edits, empty when it
   * edits none; absent when the section has no actions column.
   */
  const actionsOf = (path?: string) =>
    !withActions ? undefined : path ? (
      <ToDefault
        path={path}
        label={text(row.label)}
        blockedReason={blockedReason}
      />
    ) : null;
  const markOf = (path?: string) =>
    path && isModified(path, preferenceAt(preferences, path))
      ? resets.modified
      : undefined;
  const set = (path: string, value: unknown) => {
    if (isSettable(path)) {
      invoke("settings.set", { preference: path, value });
      return;
    }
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
        <FieldLine
          name={text(row.label)}
          explanation={text(row.description)}
          mark={markOf(row.preference)}
          actions={actionsOf(row.preference)}
        >
          {(describedById) => (
            <Switch
              checked={preferenceAt(preferences, row.preference) === true}
              onChange={(next) => set(row.preference, next)}
              label={text(row.label)}
              describedById={describedById}
              disabled={Boolean(blockedReason)}
              hint={blockedReason}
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
        <FieldLine
          name={text(row.label)}
          explanation={text(row.description)}
          mark={markOf(row.preference)}
          actions={actionsOf(row.preference)}
        >
          {() => (
            <FilterChips
              chips={options.map((option) => ({
                key: option,
                text: labels[option] ?? option,
                tone: "neutral",
                count: null,
              }))}
              selectedKeys={[String(preferenceAt(preferences, row.preference))]}
              onPick={(option) =>
                blockedReason ? undefined : set(row.preference, option)
              }
            />
          )}
        </FieldLine>
      );
    }
    case "readout":
    case "action": {
      const Control = row.control ? SETTINGS_CONTROLS[row.control] : null;
      return (
        <FieldLine
          name={text(row.label)}
          explanation={text(row.description)}
          mark={markOf(row.preference)}
          actions={actionsOf(row.preference)}
        >
          {(describedById) =>
            Control ? (
              <Control
                describedById={describedById}
                label={text(row.label)}
                argument={row.argument}
                disabledReason={blockedReason}
              />
            ) : null
          }
        </FieldLine>
      );
    }
    case "reset":
      return (
        <FieldLine name={text(row.label)} explanation={text(row.description)}>
          {(describedById) => (
            <ResetControl
              request={{ scope: row.scope, section: row.section }}
              label={text(row.label)}
              describedById={describedById}
              copy={strings}
              confirm={row.confirm}
              blockedReason={
                blockedReason ??
                (row.scope === "popped" && popped.length === 0
                  ? text("poppedNone")
                  : undefined)
              }
            />
          )}
        </FieldLine>
      );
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
  withActions,
}: {
  block: SettingsBlock;
  strings: Record<string, unknown>;
  preferences: PreferenceTable;
  disabledReason?: string;
  withActions: boolean;
}) => {
  const guard = useAppSelector(selectGuard);
  const resets = useStrings(resolveSettingsStrings).resets;
  if ("from" in block) {
    const Control = SETTINGS_CONTROLS[block.from];
    const path = block.preference;
    return (
      <Control
        label={""}
        disabledReason={disabledReason}
        rowMark={
          path && isModified(path, preferenceAt(preferences, path))
            ? resets.modified
            : undefined
        }
        rowActions={
          withActions && path ? (
            <ToDefault path={path} label={""} blockedReason={disabledReason} />
          ) : undefined
        }
      />
    );
  }
  const blockReason =
    block.guard && !guard(block.guard) ? resets.notAllowed : disabledReason;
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
            disabledReason={blockReason}
            withActions={withActions}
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
  // One grid per section: the actions column exists in every row once any row edits a preference.
  const withActions = section.blocks.some(
    (block) =>
      isShown(preferences, block.when) &&
      (editsPreference(block) ||
        ("rows" in block &&
          block.rows.some(
            (row) => isShown(preferences, row.when) && editsPreference(row),
          ))),
  );
  const blocks = section.blocks.map((block, index) =>
    isShown(preferences, block.when) ? (
      <Block
        key={index}
        block={block}
        strings={sectionStrings}
        preferences={preferences}
        disabledReason={disabledReason}
        withActions={withActions}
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
