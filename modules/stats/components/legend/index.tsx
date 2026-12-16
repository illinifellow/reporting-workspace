/**
 * Legends shared by every chart: a series key (swatch and name; the swatch takes the chart's series
 * colour by position) and a stepped scale (a word, the swatches of each step, a word). Swatches sit
 * on the text's optical centre.
 */
import styles from "@/modules/stats/components/legend/index.module.scss";

/** Props of {@link SeriesKey}. */
interface SeriesKeyProps {
  /** Position of the series (1-based): its `--chartSeries<n>` colour. */
  series: number;
  label: string;
}

/**
 * @param props - {@link SeriesKeyProps}.
 * @returns One legend entry.
 */
export const SeriesKey = ({ series, label }: SeriesKeyProps) => (
  <span className={styles.key}>
    <span className={styles.swatch} data-series={series} aria-hidden={"true"} />
    {label}
  </span>
);

/** Props of {@link StepScale}. */
interface StepScaleProps {
  low: string;
  high: string;
  /** Steps above "empty". */
  steps: number;
  /** Whether the empty step is shown first. */
  withEmpty?: boolean;
}

/**
 * @param props - {@link StepScaleProps}.
 * @returns The legend of a stepped colour scale.
 */
export const StepScale = ({
  low,
  high,
  steps,
  withEmpty = true,
}: StepScaleProps) => (
  <span className={styles.scale}>
    <span className={styles.word}>{low}</span>
    {Array.from({ length: steps + 1 }, (_, step) => step)
      .filter((step) => withEmpty || step > 0)
      .map((step) => (
        <span
          key={step}
          className={styles.swatch}
          data-step={step}
          aria-hidden={"true"}
        />
      ))}
    <span className={styles.word}>{high}</span>
  </span>
);
