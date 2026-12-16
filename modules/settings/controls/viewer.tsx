/**
 * Viewer controls: the target viewer's layout, the prior viewers' layout (each a glyph picker
 * with what a reset would change) and the series order. The rows around them, and which mode
 * shows which, are in `config.yaml`.
 */
import classnames from "classnames";
import { LuMoveRight } from "react-icons/lu";
import Button from "@/components/button";
import { GridGlyph } from "@/components/gridglyph";
import { RankList } from "@/components/ranklist";
import { Select } from "@/components/select";
import { FieldLine } from "@/components/fieldline";
import { useStrings } from "@/modules/i18n";
import {
  SETTINGS_CONFIG,
  type SeriesOrderEntry,
} from "@/modules/settings/config";
import { settingsActions } from "@/modules/settings/reducer";
import {
  firstFreePair,
  pairsHeldElsewhere,
  seriesPairKey,
  type SeriesPair,
} from "@/modules/settings/seriesOrder";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { usePreference } from "@/modules/settings/usePreference";
import styles from "@/modules/settings/index.module.scss";
import { useAppDispatch } from "@/store/hooks";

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
        title={labels[id]}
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

/**
 * "current ⟶ default" with Reset: what a reset would change, drawn as two glyphs.
 *
 * @param props - Current and target layouts, captions, the reset handler and copy.
 * @returns The arrangement readout.
 */
const Arrangement = ({
  current,
  target,
  targetCaption,
  onReset,
  strings,
}: {
  current: string;
  target: string;
  targetCaption: string;
  onReset: () => void;
  strings: Record<string, string> & { layouts: Record<string, string> };
}) => {
  const glyph = (id: string) => {
    const layout = SETTINGS_CONFIG.layouts[id];
    return layout ? (
      <GridGlyph
        rows={layout.rows}
        columns={layout.columns}
        label={strings.layouts[id]}
      />
    ) : null;
  };
  return (
    <span className={styles.arrangement}>
      {glyph(current)}
      <span className={styles.arrangementCaption}>{strings.current}</span>
      <LuMoveRight className={styles.arrangementArrow} aria-hidden={"true"} />
      {glyph(target)}
      <span className={styles.arrangementCaption}>{targetCaption}</span>
      <Button
        variant={"secondary"}
        size={"small"}
        disabled={current === target}
        title={strings.resetHint}
        onClick={onReset}
      >
        {strings.reset}
      </Button>
    </span>
  );
};

/** @returns The target viewer's layout picker with its reset to the default. */
export const TargetLayoutControl = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveSettingsStrings).viewer;
  const [targetLayout, setTargetLayout] = usePreference(
    "viewer",
    "targetLayout",
  );
  return (
    <span className={styles.stack}>
      <LayoutPicker
        value={targetLayout}
        onChange={setTargetLayout}
        labels={strings.layouts}
      />
      <Arrangement
        current={targetLayout}
        target={SETTINGS_CONFIG.defaults.viewer.targetLayout}
        targetCaption={strings.defaultLabel}
        onReset={() =>
          dispatch(
            settingsActions.RESET_PREFERENCES({
              section: "viewer",
              keys: ["targetLayout"],
            }),
          )
        }
        strings={strings}
      />
    </span>
  );
};

/** @returns The prior viewers' layout picker with its reset to the target's layout. */
export const PriorLayoutControl = () => {
  const strings = useStrings(resolveSettingsStrings).viewer;
  const [targetLayout] = usePreference("viewer", "targetLayout");
  const [priorLayout, setPriorLayout] = usePreference("viewer", "priorLayout");
  return (
    <span className={styles.stack}>
      <LayoutPicker
        value={priorLayout}
        onChange={setPriorLayout}
        labels={strings.layouts}
      />
      <Arrangement
        current={priorLayout}
        target={targetLayout}
        targetCaption={strings.targetsLabel}
        onReset={() => setPriorLayout(targetLayout)}
        strings={strings}
      />
    </span>
  );
};

/** @returns The series order row: a ranked list of plane and weighting pairs, and its reset. */
export const SeriesOrderControl = () => {
  const dispatch = useAppDispatch();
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
    <FieldLine
      name={strings.seriesOrder}
      explanation={strings.seriesOrderDescription}
      under={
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
          <Button
            variant={"ghost"}
            size={"small"}
            onClick={() =>
              dispatch(
                settingsActions.RESET_PREFERENCES({
                  section: "viewer",
                  keys: ["seriesOrder"],
                }),
              )
            }
          >
            {strings.resetOrder}
          </Button>
        </div>
      }
    >
      {() => null}
    </FieldLine>
  );
};
