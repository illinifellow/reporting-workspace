/**
 * Commands of the Stats screen: open one of its sub-screens, pick the period its charts cover.
 *
 * Both open the screen when it is not shown, as a press in its side list would after opening it.
 */
import { LuCalendarRange, LuChartColumn } from "react-icons/lu";
import { z } from "zod";
import type { CommandDescriptor } from "@/modules/command/types";
import { STATS_SECTIONS, type StatsSection } from "@/modules/stats/config";
import { statsActions } from "@/modules/stats/reducer";
import { STATS_RANGES, type StatsRange } from "@/modules/stats/shared";
import { workstationActions } from "@/modules/workstation/reducer";

/** The Stats commands. */
export const STATS_COMMANDS: readonly CommandDescriptor[] = [
  {
    id: "stats.section",
    guard: "stats.own",
    area: "general",
    icon: LuChartColumn,
    palette: false,
    args: z
      .object({
        section: z.enum(STATS_SECTIONS).describe("A Stats sub-screen"),
      })
      .strict(),
    surface: () => "stats",
    run: (args) => [
      statsActions.OPEN_SECTION((args as { section: StatsSection }).section),
      workstationActions.OPEN_SCREEN("stats"),
    ],
  },
  {
    id: "stats.range",
    guard: "stats.own",
    area: "general",
    icon: LuCalendarRange,
    palette: false,
    args: z
      .object({
        range: z
          .enum(STATS_RANGES)
          .describe("The period: today, the last 7 days, 30 days or 6 months"),
      })
      .strict(),
    surface: () => "stats",
    run: (args) => [
      statsActions.SET_RANGE((args as { range: StatsRange }).range),
      workstationActions.OPEN_SCREEN("stats"),
    ],
  },
];
