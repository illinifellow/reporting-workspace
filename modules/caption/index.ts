/**
 * Captions of key images: one short line under a frame, built from what the frame shows.
 *
 * Every word, separator and rule lives in `config.yaml`; this module only fills the template. A
 * target frame reads "Sag T2, right parasagittal, L4-L5, image 7/15"; a prior adds "prior Mar 2,
 * 2024". Parts whose placeholders are empty for a frame are dropped, never shown as blanks.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawCaptionConfig from "@/modules/caption/config.yaml";
import type { KeyImageMeta } from "@/modules/keyimage/types";
import { filterLatin } from "@/modules/report/schema";

/** Validated caption config. */
export const CAPTION_CONFIG = parseConfig(
  z
    .object({
      parts: z.array(z.string().min(1)).min(1),
      priorPart: z.string().min(1),
      separator: z.string(),
      seriesFallback: z.string().min(1),
      planes: z
        .object({
          sagittal: z.string(),
          axial: z.string(),
          coronal: z.string(),
          oblique: z.string(),
        })
        .strict(),
      sides: z
        .object({ left: z.string(), right: z.string(), midline: z.string() })
        .strict(),
      months: z.array(z.string()).length(12),
      dateFormat: z.string().min(1),
    })
    .strict(),
  rawCaptionConfig,
  "modules/caption/config.yaml",
);

/** The caption config's shape. */
export type CaptionConfig = typeof CAPTION_CONFIG;

/**
 * Fills `{name}` placeholders.
 *
 * @param template - Template text.
 * @param values - Values by name; an absent or empty value counts as empty.
 * @returns The text, and whether every placeholder in it was empty.
 */
const fill = (
  template: string,
  values: Readonly<Record<string, string>>,
): { text: string; empty: boolean } => {
  let filled = 0;
  let placeholders = 0;
  const text = template.replace(/\{(\w+)\}/g, (_, name: string) => {
    placeholders += 1;
    const value = values[name] ?? "";
    if (value) filled += 1;
    return value;
  });
  return { text, empty: placeholders > 0 && filled === 0 };
};

/**
 * Formats a DICOM (`YYYYMMDD`) or ISO date.
 *
 * @param value - The study date.
 * @param config - Caption config.
 * @returns "Mar 2, 2024", or the value unchanged when it is neither form.
 */
export const formatStudyDate = (
  value: string,
  config: CaptionConfig = CAPTION_CONFIG,
): string => {
  const match = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(value);
  if (!match) return value;
  const [, year, month, day] = match;
  const monthIndex = Number(month) - 1;
  if (monthIndex < 0 || monthIndex > 11) return value;
  return fill(config.dateFormat, {
    year,
    month: config.months[monthIndex],
    day: String(Number(day)),
  }).text;
};

/**
 * Builds the caption of a captured frame.
 *
 * @param meta - What the frame shows (series, plane, image index, level, side, prior).
 * @param config - Caption config (tests pass their own).
 * @returns The caption, Latin-only (characters outside the report's set are dropped).
 */
export const buildCaption = (
  meta: Pick<
    KeyImageMeta,
    | "seriesDescription"
    | "plane"
    | "imageIndex"
    | "imageCount"
    | "studyDate"
    | "isPrior"
    | "level"
    | "side"
  >,
  config: CaptionConfig = CAPTION_CONFIG,
): string => {
  const plane = config.planes[meta.plane];
  const values: Record<string, string> = {
    series: filterLatin(meta.seriesDescription).text.trim(),
    plane,
    level: meta.level ?? "",
    side: meta.side ? config.sides[meta.side] : "",
    index: meta.imageIndex > 0 ? String(meta.imageIndex) : "",
    count: meta.imageCount > 0 ? String(meta.imageCount) : "",
    date: meta.studyDate ? formatStudyDate(meta.studyDate, config) : "",
  };
  if (!values.series) values.series = fill(config.seriesFallback, values).text;
  const parts = [...config.parts, ...(meta.isPrior ? [config.priorPart] : [])]
    .map((part) => fill(part, values))
    .filter((part) => !part.empty && part.text.trim())
    .map((part) => part.text.trim());
  return filterLatin(parts.join(config.separator)).text;
};
