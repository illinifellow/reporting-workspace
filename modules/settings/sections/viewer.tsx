/**
 * Viewer: Multiviewer, the target viewer's layout (and whether every viewer uses it), the prior
 * viewers' layout, the series order (and whether every viewer uses it), auto compare and auto
 * sync. Each mode shows its own rows: the prior viewers' rows appear only while their own layout
 * or order is in use.
 */
import classnames from "classnames";
import { LuMoveRight } from "react-icons/lu";
import Button from "@/components/button";
import { GridGlyph } from "@/components/gridglyph";
import { Orderable } from "@/components/orderable";
import { Select } from "@/components/select";
import { SettingRow } from "@/components/settingRow";
import { useStrings } from "@/modules/i18n";
import {
  SETTINGS_CONFIG,
  type SeriesOrderEntry,
} from "@/modules/settings/config";
import { settingsActions } from "@/modules/settings/reducer";
import { ToggleRow } from "@/modules/settings/sections/toggleRow";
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

/** @returns The Viewer section. */
export const ViewerSection = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveSettingsStrings).viewer;
  const [targetLayout, setTargetLayout] = usePreference(
    "viewer",
    "targetLayout",
  );
  const [priorLayout, setPriorLayout] = usePreference("viewer", "priorLayout");
  const [useEverywhere] = usePreference("viewer", "useLayoutEverywhere");
  const [order, setOrder] = usePreference("viewer", "seriesOrder");
  const defaults = SETTINGS_CONFIG.defaults.viewer;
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
    <>
      <ToggleRow
        section={"viewer"}
        field={"multiviewer"}
        label={strings.multiviewer}
        description={strings.multiviewerDescription}
      />
      <h3 className={styles.subheading}>{strings.targetHeading}</h3>
      <SettingRow
        label={strings.targetLayout}
        description={strings.targetLayoutDescription}
      >
        {() => (
          <span className={styles.stack}>
            <LayoutPicker
              value={targetLayout}
              onChange={setTargetLayout}
              labels={strings.layouts}
            />
            <Arrangement
              current={targetLayout}
              target={defaults.targetLayout}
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
        )}
      </SettingRow>
      <ToggleRow
        section={"viewer"}
        field={"useLayoutEverywhere"}
        label={strings.useLayoutEverywhere}
        description={strings.useLayoutEverywhereDescription}
      />
      {useEverywhere ? null : (
        <>
          <h3 className={styles.subheading}>{strings.priorHeading}</h3>
          <SettingRow
            label={strings.priorLayout}
            description={strings.priorLayoutDescription}
          >
            {() => (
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
            )}
          </SettingRow>
        </>
      )}
      <SettingRow
        label={strings.seriesOrder}
        description={strings.seriesOrderDescription}
        below={
          <div className={styles.order}>
            <Orderable<SeriesOrderEntry>
              items={order}
              onChange={setOrder}
              itemKey={seriesPairKey}
              strings={strings.orderable}
              createItem={() => firstFreePair(order, planes, weightings)}
              renderItem={(entry, index, update) => {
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
      </SettingRow>
      <ToggleRow
        section={"viewer"}
        field={"useOrderEverywhere"}
        label={strings.useOrderEverywhere}
        description={strings.useOrderEverywhereDescription}
      />
      <ToggleRow
        section={"viewer"}
        field={"autoCompare"}
        label={strings.autoCompare}
        description={strings.autoCompareDescription}
      />
      <ToggleRow
        section={"viewer"}
        field={"autoSync"}
        label={strings.autoSync}
        description={strings.autoSyncDescription}
      />
    </>
  );
};

export default ViewerSection;
