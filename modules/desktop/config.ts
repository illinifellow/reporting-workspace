/**
 * Desktop shell configuration: `modules/desktop/config.yaml` parsed and validated once.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawDesktopConfig from "@/modules/desktop/config.yaml";

/** Menus of the shell a command can be filed under. */
export const DESKTOP_MENUS = [
  "app",
  "file",
  "edit",
  "view",
  "viewer",
  "report",
] as const;

/** One of {@link DESKTOP_MENUS}. */
export type DesktopMenu = (typeof DESKTOP_MENUS)[number];

/** The validated configuration: command areas per menu, in section order. */
export const DESKTOP_CONFIG = parseConfig(
  z
    .object({
      menus: z
        .partialRecord(z.enum(DESKTOP_MENUS), z.array(z.string().min(1)).min(1))
        .refine((menus) => {
          const areas = Object.values(menus).flat();
          return new Set(areas).size === areas.length;
        }, "an area is filed under one menu"),
    })
    .strict(),
  rawDesktopConfig,
  "modules/desktop/config.yaml",
);
