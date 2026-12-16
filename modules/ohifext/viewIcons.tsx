/**
 * Glyphs of the toolbar's view toggles, registered in OHIF's icon set under the names
 * `config.yaml` `viewTools` gives them: compare (two studies trading places), slice link open and
 * closed, cine play and pause.
 */
import type { SVGProps } from "react";
import { Icons } from "@ohif/ui-next";
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";

type GlyphProps = SVGProps<SVGSVGElement>;

const Compare = (props: GlyphProps) => (
  <svg
    viewBox={"0 0 24 24"}
    width={24}
    height={24}
    fill={"none"}
    stroke={"currentColor"}
    strokeWidth={1.6}
    strokeLinecap={"round"}
    strokeLinejoin={"round"}
    aria-hidden={"true"}
    {...props}
  >
    <circle cx={5} cy={6} r={3} fill={"currentColor"} />
    <circle cx={19} cy={18} r={3} fill={"currentColor"} />
    <path
      d={
        "M12 6h5a2 2 0 0 1 2 2v7M12 18H7a2 2 0 0 1-2-2V9m10 0-3-3 3-3M9 15l3 3-3 3"
      }
    />
  </svg>
);

/** Two chain halves; `closed` joins them with a bar. */
const linkGlyph = (closed: boolean) => {
  const Link = (props: GlyphProps) => (
    <svg
      viewBox={"0 0 512 512"}
      width={24}
      height={24}
      fill={"none"}
      stroke={"currentColor"}
      strokeWidth={34.13}
      strokeLinecap={"square"}
      strokeLinejoin={"round"}
      aria-hidden={"true"}
      {...props}
    >
      <path
        d={`M200.66 352H144a96 96 0 0 1 0-192h55.41m113.18 0H368a96 96 0 0 1 0 192h-56.66${closed ? "m-142.27-96h175.86" : ""}`}
      />
    </svg>
  );
  return Link;
};

/** One filled glyph drawn at three quarters of its box, centred on (224, 256) of a 512 grid. */
const solidGlyph = (path: string) => {
  const side = 512 / 0.75;
  const viewBox = [224 - side / 2, 256 - side / 2, side, side]
    .map((value) => Math.round(value * 100) / 100)
    .join(" ");
  const Glyph = (props: GlyphProps) => (
    <svg
      viewBox={viewBox}
      width={24}
      height={24}
      fill={"currentColor"}
      aria-hidden={"true"}
      {...props}
    >
      <path d={path} />
    </svg>
  );
  return Glyph;
};

const PLAY_PATH =
  "M424.4 214.7L72.4 6.6C43.8-10.3 0 6.1 0 47.9V464c0 37.5 40.7 60.1 72.4 41.3l352-208c31.4-18.5 31.5-64.1 0-82.6z";
const PAUSE_PATH =
  "M144 479H48c-26.5 0-48-21.5-48-48V79c0-26.5 21.5-48 48-48h96c26.5 0 48 21.5 48 48v352c0 26.5-21.5 48-48 48zm304-48V79c0-26.5-21.5-48-48-48h-96c-26.5 0-48 21.5-48 48v352c0 26.5 21.5 48 48 48h96c26.5 0 48-21.5 48-48z";

let registered = false;

/** Adds the glyphs to OHIF's icon set; OHIF keeps one set per page, so later calls do nothing. */
export const registerViewIcons = () => {
  if (registered) return;
  registered = true;
  const { compare, link, cine } = OHIFEXT_CONFIG.viewTools;
  Icons.addIcon(compare.icon, Compare);
  Icons.addIcon(link.icon, linkGlyph(false));
  Icons.addIcon(link.iconLinked, linkGlyph(true));
  Icons.addIcon(cine.icon, solidGlyph(PLAY_PATH));
  Icons.addIcon(cine.iconPlaying, solidGlyph(PAUSE_PATH));
};
