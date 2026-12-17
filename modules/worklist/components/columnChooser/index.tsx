/**
 * The worklist's column chooser, a settings block (Settings → Workflow): a line with its
 * explanation, and under it one switch per table column in the table's order. A switch shows or hides its
 * column at once; the choice lives in the worklist view, so it is kept and synced with the tab and
 * the sort. A `fixed` column (the patient's name, the row's open button) stays on, inert, saying
 * why. The line carries the settings' modified mark while any column differs from its default.
 */
import { SettingRow } from "@/components/settingRow";
import { Toggle } from "@/components/toggle";
import { useStrings } from "@/modules/i18n";
import type { SettingsControlProps } from "@/modules/settings/controls/types";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { COLUMN_ORDER, WORKLIST_COLUMNS } from "@/modules/worklist/config";
import { worklistActions } from "@/modules/worklist/reducer";
import {
  selectColumnChoices,
  selectShownColumns,
} from "@/modules/worklist/selectors";
import { resolveWorklistStrings } from "@/modules/worklist/strings";
import styles from "@/modules/worklist/components/columnChooser/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/**
 * @param props - {@link SettingsControlProps}: `disabledReason` makes every switch inert;
 *   `rowActions` fills the actions column.
 * @returns The block.
 */
export const ColumnChooser = ({
  disabledReason,
  rowActions,
}: SettingsControlProps) => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveWorklistStrings);
  const modified = useStrings(resolveSettingsStrings).resets.modified;
  const shown = useAppSelector(selectShownColumns);
  const choices = useAppSelector(selectColumnChoices);
  return (
    <SettingRow
      label={strings.columnChooser.title}
      description={strings.columnChooser.description}
      mark={
        COLUMN_ORDER.some(
          (column) =>
            !WORKLIST_COLUMNS[column].fixed &&
            choices[column] !== undefined &&
            choices[column] !== WORKLIST_COLUMNS[column].visible,
        )
          ? modified
          : undefined
      }
      actions={rowActions}
      below={
        <ul className={styles.columns}>
          {COLUMN_ORDER.map((column) => {
            const reason = WORKLIST_COLUMNS[column].fixed
              ? strings.columnChooser.fixed
              : disabledReason;
            return (
              <li key={column} className={styles.column}>
                <Toggle
                  size={"compact"}
                  checked={shown.includes(column)}
                  onChange={(next) =>
                    dispatch(
                      worklistActions.SET_COLUMN_VISIBLE({
                        column,
                        visible: next,
                      }),
                    )
                  }
                  label={strings.columns[column]}
                  disabled={Boolean(reason)}
                  hint={reason}
                />
                <span className={"truncate"} aria-hidden={"true"}>
                  {strings.columns[column]}
                </span>
              </li>
            );
          })}
        </ul>
      }
    >
      {() => null}
    </SettingRow>
  );
};

export default ColumnChooser;
