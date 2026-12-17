/**
 * @file The avatar menu's declaration (`modules/user/menu/config.yaml`), validated: groups of command
 * rows. An unknown command id fails the import, naming the file and the row.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import { findCommand } from "@/modules/command/catalog";
import rawMenu from "@/modules/user/menu/config.yaml";

const ROW_SCHEMA = z
  .object({
    command: z
      .string()
      .refine((id) => Boolean(findCommand(id)), "no such command"),
    /** Key of a short label in `modules/user/menu/strings.yaml`; absent: the command's title. */
    label: z.string().optional(),
    tone: z.enum(["default", "danger"]).default("default"),
  })
  .strict();

/** One row of the avatar menu. */
export type UserMenuRow = z.infer<typeof ROW_SCHEMA>;

/** The validated avatar menu: groups in order, each with its rows in order. */
export const USER_MENU = parseConfig(
  z
    .object({
      groups: z
        .array(z.object({ rows: z.array(ROW_SCHEMA).min(1) }).strict())
        .min(1),
    })
    .strict(),
  rawMenu,
  "modules/user/menu/config.yaml",
);
