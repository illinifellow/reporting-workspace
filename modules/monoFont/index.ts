/**
 * Monospace font loader: registers the configured Decima Mono X faces with the FontFace API.
 *
 * `--monoFont` in `pages/styles.scss` names the family first and falls back to the system monospace,
 * so text renders at once and switches when the faces arrive (`display: swap`). Loading happens once
 * per page; outside a browser with the FontFace API it does nothing.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import { logger } from "@/modules/logger";
import rawMonoFontConfig from "@/modules/monoFont/config.yaml";

/** Validated font config. */
export const MONO_FONT_CONFIG = parseConfig(
  z
    .object({
      family: z.string().min(1),
      faces: z
        .array(
          z
            .object({
              url: z.string().startsWith("/fonts/"),
              weight: z.string(),
              style: z.enum(["normal", "italic"]),
            })
            .strict(),
        )
        .min(1),
    })
    .strict(),
  rawMonoFontConfig,
  "modules/monoFont/config.yaml",
);

let loading: Promise<void> | null = null;

/**
 * Loads and registers every configured face, once.
 *
 * @returns Resolves when all faces are registered (or immediately outside a browser); a face that
 *   fails to load is logged and skipped, the fallback font covering for it.
 */
export const ensureMonoFontLoaded = (): Promise<void> => {
  if (
    typeof document === "undefined" ||
    typeof FontFace === "undefined" ||
    !document.fonts
  )
    return Promise.resolve();
  loading ??= Promise.all(
    MONO_FONT_CONFIG.faces.map(async (face) => {
      try {
        const fontFace = new FontFace(
          MONO_FONT_CONFIG.family,
          `url(${face.url}) format("woff2")`,
          {
            weight: face.weight,
            style: face.style,
            display: "swap",
          },
        );
        document.fonts.add(await fontFace.load());
      } catch (error) {
        logger.warn("mono font face failed to load", { url: face.url }, error);
      }
    }),
  ).then(() => undefined);
  return loading;
};
