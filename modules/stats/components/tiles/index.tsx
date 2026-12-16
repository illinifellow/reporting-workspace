/**
 * Headline tiles: each a label, a big value, a meter filled to `fill` with a mark at `mark` (both
 * 0 … 1; no meter when `fill` is null, no mark when `mark` is), and a caption under it. The caller decides every word and number.
 */
import type { CSSProperties, ReactNode } from "react";
import styles from "@/modules/stats/components/tiles/index.module.scss";

/** One tile. */
export interface TileDatum {
  key: string;
  label: string;
  value: string;
  /** Share of the meter filled, or `null` for a tile without a meter. */
  fill: number | null;
  /** Where the reference mark sits, or `null` for none. */
  mark: number | null;
  caption: ReactNode;
}

/** Props of {@link Tiles}. */
interface TilesProps {
  tiles: TileDatum[];
}

/**
 * @param props - {@link TilesProps}.
 * @returns The row of tiles.
 */
export const Tiles = ({ tiles }: TilesProps) => (
  <div className={styles.tiles}>
    {tiles.map((tile) => (
      <article key={tile.key} className={styles.tile}>
        <span className={styles.label}>{tile.label}</span>
        {/* A value is set in the value face; a word in its place ("On a break") in the text face. */}
        <strong
          className={styles.value}
          data-words={/\d/.test(tile.value) ? undefined : ""}
        >
          {tile.value}
        </strong>
        {tile.fill === null ? null : (
          <span
            className={styles.meter}
            style={
              {
                "--meterFill": tile.fill,
                "--meterMark": tile.mark ?? 0,
              } as CSSProperties
            }
            data-mark={tile.mark !== null}
            aria-hidden={"true"}
          />
        )}
        <span className={styles.caption}>{tile.caption}</span>
      </article>
    ))}
  </div>
);

/** Class of a number inside a caption (mono font). */
export const tileNumberClass = styles.number;
