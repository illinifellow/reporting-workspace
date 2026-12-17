/**
 * Viewer controls: the target viewer's layout, the prior viewers' layout (each a glyph picker)
 * and the series order; their rows carry the changed mark and the reset to default. The rows around them, and which mode
 * shows which, are in `config.yaml`.
 */
import classnames from "classnames";
import { GridGlyph } from "@/components/gridglyph";
import { RankList } from "@/components/ranklist";
import { Select } from "@/components/select";
import { SettingRow } from "@/components/settingRow";
import { useStrings } from "@/modules/i18n";
import {
  SETTINGS_CONFIG,
  type SeriesOrderEntry,
} from "@/modules/settings/config";
import {
  firstFreePair,
  pairsHeldElsewhere,
  seriesPairKey,
  type SeriesPair,
} from "@/modules/settings/seriesOrder";
import type { SettingsControlProps } from "@/modules/settings/controls/types";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { usePreference } from "@/modules/settings/usePreference";
import styles from "@/modules/settings/index.module.scss";

/**
 * The layout picker: one glyph button per configured layout.
 *
 * @param props.value - Chosen layout id.
 * @param props.onChange - Called with the picked id.
 * @param props.labels - Layout names by id.
 * @returns The picker.
 */
const LayoutPicker = ({
  value,
  onChange,
  labels,
}: {
  value: string;
  onChange: (id: string) => void;
  labels: Record<string, string>;
}) => (
  <span className={styles.layouts} role={"radiogroup"}>
    {Object.entries(SETTINGS_CONFIG.layouts).map(([id, layout]) => (
      <button
        key={id}
        type={"button"}
        role={"radio"}
        aria-checked={id === value}
        className={classnames(styles.layoutChoice, {
          [styles._current]: id === value,
        })}
        data-hint={labels[id]}
        onClick={() => onChange(id)}
      >
        <GridGlyph
          rows={layout.rows}
          columns={layout.columns}
          label={labels[id]}
        />
      </button>
    ))}
  </span>
);

/** @returns The target viewer's layout picker; its row resets it to the default. */
export const TargetLayoutControl = () => {
  const strings = useStrings(resolveSettingsStrings).viewer;
  const [targetLayout, setTargetLayout] = usePreference(
    "viewer",
    "targetLayout",
  );
  return (
    <LayoutPicker
      value={targetLayout}
      onChange={setTargetLayout}
      labels={strings.layouts}
    />
  );
};

/** @returns The prior viewers' layout picker; its row resets it to the default. */
export const PriorLayoutControl = () => {
  const strings = useStrings(resolveSettingsStrings).viewer;
  const [priorLayout, setPriorLayout] = usePreference("viewer", "priorLayout");
  return (
    <LayoutPicker
      value={priorLayout}
      onChange={setPriorLayout}
      labels={strings.layouts}
    />
  );
};

/**
 * The series order row: a ranked list of plane and weighting pairs, and its reset.
 *
 * @param props - Row decoration from the settings pane ({@link SettingsControlProps}).
 * @returns The row.
 */
export const SeriesOrderControl = ({
  rowMark,
  rowActions,
}: SettingsControlProps) => {
  const strings = useStrings(resolveSettingsStrings).viewer;
  const [order, setOrder] = usePreference("viewer", "seriesOrder");
  const { planes, weightings } = SETTINGS_CONFIG;
  const pairOptions = (
    values: readonly string[],
    pair: (value: string) => SeriesPair,
    held: Set<string>,
    label: (value: string) => string,
  ) =>
    values.map((value) => {
      const taken = held.has(seriesPairKey(pair(value)));
      return {
        value,
        label: label(value),
        disabled: taken,
        hint: taken ? strings.pairTaken : undefined,
      };
    });
  return (
    <SettingRow
      label={strings.seriesOrder}
      description={strings.seriesOrderDescription}
      mark={rowMark}
      actions={rowActions}
      below={
        <div className={styles.order}>
          <RankList<SeriesOrderEntry>
            entries={order}
            onUpdate={setOrder}
            entryKey={seriesPairKey}
            labels={strings.rankList}
            makeEntry={() => firstFreePair(order, planes, weightings)}
            renderEntry={(entry, index, update) => {
              const held = pairsHeldElsewhere(order, index);
              return (
                <span className={styles.orderEntry}>
                  <Select
                    value={entry.plane}
                    options={pairOptions(
                      planes,
                      (plane) => ({ ...entry, plane }),
                      held,
                      (plane) => strings.planes[plane] ?? plane,
                    )}
                    label={strings.plane}
                    onChange={(plane) => update({ ...entry, plane })}
                  />
                  <Select
                    value={entry.weighting}
                    options={pairOptions(
                      weightings,
                      (weighting) => ({ ...entry, weighting }),
                      held,
                      (weighting) => weighting,
                    )}
                    label={strings.weighting}
                    onChange={(weighting) => update({ ...entry, weighting })}
                  />
                </span>
              );
            }}
          />
        </div>
      }
    >
      {() => null}
    </SettingRow>
  );
};
