/**
 * The Stats screen: full screen in place of the dock, like Settings. The sub-screen list on the
 * left (its own tile, with a note that the numbers are the reader's own), the open sub-screen on the
 * right under its title, a one-line lead and the period switch. Today's work always shows today, so
 * there the switch stays in place, inert, saying why. Mounting it loads the open sub-screen.
 */
import classnames from "classnames";
import { useEffect, type ComponentType } from "react";
import type { IconType } from "react-icons";
import {
  LuCalendarDays,
  LuClock,
  LuFileCheck,
  LuGauge,
  LuRotateCcw,
} from "react-icons/lu";
import { CommandButton } from "@/modules/command/commandButton";
import { commandMark, useInvoke } from "@/modules/command/useCommand";
import { formatUiString, useStrings } from "@/modules/i18n";
import {
  STATS_CONFIG,
  type StatsRange,
  type StatsSection,
} from "@/modules/stats/config";
import { statsActions } from "@/modules/stats/reducer";
import { Reporting } from "@/modules/stats/sections/reporting";
import { SecondLooks } from "@/modules/stats/sections/secondlooks";
import { Speed } from "@/modules/stats/sections/speed";
import { Today } from "@/modules/stats/sections/today";
import { Workload } from "@/modules/stats/sections/workload";
import {
  selectStatsRange,
  selectStatsSection,
} from "@/modules/stats/selectors";
import { resolveStatsStrings } from "@/modules/stats/strings";
import styles from "@/modules/stats/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import Scroller from "@/components/scroller";
import { formatDateTime } from "@/modules/datetime";
import { SURFACE_MARK } from "@/components/dismiss";

/** Body and icon of each sub-screen. */
const SECTIONS: Readonly<
  Record<StatsSection, { body: ComponentType; icon: IconType }>
> = {
  today: { body: Today, icon: LuClock },
  speed: { body: Speed, icon: LuGauge },
  secondlooks: { body: SecondLooks, icon: LuRotateCcw },
  reporting: { body: Reporting, icon: LuFileCheck },
  workload: { body: Workload, icon: LuCalendarDays },
};

/**
 * Today's date as the Today lead shows it.
 *
 * @returns E.g. `Tuesday 16 December`.
 */
const todayWords = () => formatDateTime(Date.now(), "today");

/** @returns The Stats screen. */
export const StatsScreen = () => {
  const dispatch = useAppDispatch();
  const invoke = useInvoke();
  const strings = useStrings(resolveStatsStrings);
  const section = useAppSelector(selectStatsSection);
  const chosenRange = useAppSelector(selectStatsRange);
  const todayOnly = section === "today";
  const range: StatsRange = todayOnly ? "today" : chosenRange;
  const Body = SECTIONS[section].body;
  useEffect(() => {
    dispatch(statsActions.LOAD());
  }, [dispatch]);
  return (
    <div className={styles.screen} data-surface={"stats"}>
      <nav
        {...SURFACE_MARK}
        className={styles.sidebar}
        aria-label={strings.sectionsLabel}
      >
        <p className={styles.sidebarTitle}>{strings.title}</p>
        {STATS_CONFIG.sections.map((id) => {
          const Icon = SECTIONS[id].icon;
          return (
            <button
              key={id}
              type={"button"}
              className={classnames(styles.sidebarItem, {
                [styles._current]: id === section,
              })}
              aria-current={id === section}
              {...commandMark("stats.section", { section: id })}
              onClick={() => invoke("stats.section", { section: id })}
            >
              <Icon className={styles.sidebarIcon} aria-hidden={"true"} />
              <span className={"truncate"}>{strings.sections[id]}</span>
            </button>
          );
        })}
        <p className={styles.privacy}>{strings.privacy}</p>
      </nav>
      <section
        {...SURFACE_MARK}
        className={styles.pane}
        aria-labelledby={"statsSectionTitle"}
      >
        <header className={styles.header}>
          <div className={styles.heading}>
            <h1 id={"statsSectionTitle"} className={styles.title}>
              {strings.sections[section]}
            </h1>
            <p className={styles.lead}>
              {formatUiString(strings.leads[section], { date: todayWords() })}
            </p>
          </div>
          <div
            className={styles.ranges}
            role={"radiogroup"}
            aria-label={strings.rangeLabel}
            aria-disabled={todayOnly}
            data-hint={todayOnly ? strings.rangeTodayOnly : undefined}
          >
            {STATS_CONFIG.ranges.map((id) => (
              <button
                key={id}
                type={"button"}
                role={"radio"}
                aria-checked={id === range}
                disabled={todayOnly}
                className={classnames(styles.range, {
                  [styles._current]: id === range,
                })}
                {...commandMark("stats.range", { range: id })}
                onClick={() => invoke("stats.range", { range: id })}
              >
                {strings.ranges[id]}
              </button>
            ))}
          </div>
          <CommandButton id={"settings.close"} />
        </header>
        <Scroller className={styles.body} key={section} casts>
          <Body />
        </Scroller>
      </section>
    </div>
  );
};

export default StatsScreen;
