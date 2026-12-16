/**
 * Stats transforms: the data the charts draw. Breaks if the calendar puts a day under the wrong
 * weekday or month, the colour steps stop growing with the value, the working-day median counts
 * today, fatigue rates stop being per 100 cases, the day's stretches land at the wrong clock time,
 * factor groups lose their natural order, or the Today screen asks for other periods than it shows.
 */
import type { DayRollup } from "@/modules/stats/services";
import rawStrings from "@/modules/stats/strings.yaml";
import {
  addDays,
  buildCalendar,
  buildHeatmap,
  compare,
  dateTicks,
  dayFrame,
  daySegments,
  fatiguePoints,
  formatDuration,
  formatMinutes,
  hourTicks,
  isoWeekday,
  localMinutes,
  median,
  minuteTicks,
  niceTicks,
  orderGroups,
  sectionRequests,
  speedPoints,
  stepOf,
  tickLabel,
  workingDayBars,
} from "@/modules/stats/transforms";

/** Month names of the English copy. */
const MONTHS: string[] = (rawStrings as { en: { months: string[] } }).en.months;

/**
 * A day roll-up.
 *
 * @param date - Local date.
 * @param casesSigned - Cases.
 * @returns The roll-up.
 */
const day = (date: string, casesSigned: number): DayRollup => ({
  date,
  casesSigned,
  activeMs: casesSigned * 480_000,
  boutCount: 1,
  longestBoutMs: 0,
  breakCount: 0,
  breakMs: 0,
});

describe("dates and numbers", () => {
  it("knows weekdays and shifts dates across months", () => {
    expect(isoWeekday("2026-12-14")).toBe(1);
    expect(isoWeekday("2026-12-20")).toBe(7);
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("prints durations as hours and minutes and minutes per case with one decimal", () => {
    expect(formatDuration(4 * 3_600_000 + 50 * 60_000)).toBe("4 h 50 m");
    expect(formatDuration(35 * 60_000)).toBe("35 m");
    expect(formatDuration(-5)).toBe("0 m");
    expect(formatMinutes(504_000)).toBe("8.4");
  });

  it("covers the maximum with round ticks from zero", () => {
    expect(niceTicks(41)).toEqual([0, 20, 40, 60]);
    expect(niceTicks(10.9)).toEqual([0, 5, 10, 15]);
    expect(niceTicks(14.2)).toEqual([0, 5, 10, 15]);
    expect(niceTicks(0)).toEqual([0, 1]);
    expect(niceTicks(0.3)).toEqual([0, 0.1, 0.2, 0.3]);
    expect(niceTicks(2, 4, true)).toEqual([0, 1, 2]);
    expect(tickLabel(0.1 + 0.2)).toBe("0.3");
    const ticks = niceTicks(207);
    expect(ticks[0]).toBe(0);
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(207);
  });

  it("grows the colour step with the value and keeps zero empty", () => {
    expect(stepOf(0, 1, 40)).toBe(0);
    expect(stepOf(1, 1, 40)).toBe(1);
    expect(stepOf(40, 1, 40)).toBe(4);
    const steps = [5, 15, 25, 35].map((value) => stepOf(value, 1, 40));
    expect([...steps].sort()).toEqual(steps);
    expect(stepOf(7, 7, 7)).toBe(4);
  });

  it("takes the median of odd and even counts", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBe(0);
  });
});

describe("calendar", () => {
  const window = { from: "2026-11-25", to: "2026-12-16" };
  const calendar = buildCalendar(
    [day("2026-11-25", 10), day("2026-12-01", 40), day("2026-12-16", 20)],
    window,
    MONTHS,
  );

  it("lays weeks out Monday first and leaves days outside the window empty", () => {
    expect(calendar.columns[0][0]).toBeNull();
    expect(calendar.columns[0][2]?.date).toBe("2026-11-25");
    calendar.columns.flat().forEach((cell) => {
      if (cell)
        expect(cell.date >= window.from && cell.date <= window.to).toBe(true);
    });
    const last = calendar.columns[calendar.columns.length - 1];
    expect(last[2]?.date).toBe("2026-12-16");
    expect(last[3]).toBeNull();
  });

  it("marks today, colours worked days by cases and leaves idle days empty", () => {
    const cells = calendar.columns.flat().filter((cell) => cell !== null);
    expect(cells.find((cell) => cell.today)?.date).toBe("2026-12-16");
    expect(cells.find((cell) => cell.date === "2026-12-01")?.step).toBe(4);
    expect(cells.find((cell) => cell.date === "2026-11-26")?.step).toBe(0);
  });

  it("names each month start, and the first partial month only when there is room", () => {
    expect(calendar.months.map((month) => month.label)).toEqual(["Dec"]);
    const longer = buildCalendar(
      [],
      { from: "2026-11-04", to: "2026-12-16" },
      MONTHS,
    );
    expect(longer.months).toEqual([
      { column: 0, label: "Nov" },
      { column: 4, label: "Dec" },
    ]);
  });
});

describe("heat map", () => {
  const heatmap = buildHeatmap([
    { weekday: 1, hour: 9, reads: 10, medianActiveMs: 300_000 },
    { weekday: 3, hour: 14, reads: 5, medianActiveMs: 600_000 },
    { weekday: 6, hour: 10, reads: 2, medianActiveMs: 450_000 },
  ]);

  it("shows working days, weekend days only with reads, and the span of hours with reads", () => {
    expect(heatmap.weekdays).toEqual([1, 2, 3, 4, 5, 6]);
    expect(heatmap.hours[0]).toBe(9);
    expect(heatmap.hours[heatmap.hours.length - 1]).toBe(14);
  });

  it("colours slower cells with a higher step", () => {
    expect(heatmap.cells.get("1:9")?.step).toBe(1);
    expect(heatmap.cells.get("3:14")?.step).toBe(4);
    expect(heatmap.cells.has("2:9")).toBe(false);
  });
});

describe("working days and time ticks", () => {
  it("keeps the last worked days and takes the median without today", () => {
    const { bars, median: middle } = workingDayBars(
      [
        day("2026-12-10", 30),
        day("2026-12-11", 0),
        day("2026-12-12", 40),
        day("2026-12-15", 50),
        day("2026-12-16", 2),
      ],
      "2026-12-16",
      3,
    );
    expect(bars.map((bar) => bar.key)).toEqual([
      "2026-12-12",
      "2026-12-15",
      "2026-12-16",
    ]);
    expect(bars[2].highlight).toBe(true);
    expect(middle).toBe(45);
  });

  it("ticks month starts over half a year and Mondays over a month", () => {
    const long = Array.from({ length: 180 }, (_, index) =>
      addDays("2026-06-19", index),
    );
    expect(dateTicks(long, MONTHS, 12).map((tick) => tick.label)).toEqual([
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ]);
    const short = Array.from({ length: 21 }, (_, index) =>
      addDays("2026-11-26", index),
    );
    const labels = dateTicks(short, MONTHS, 12).map((tick) => tick.label);
    expect(labels).toEqual(["26 Nov", "30 Nov", "7 Dec", "14 Dec"]);
    const mondays = Array.from({ length: 5 }, (_, index) =>
      addDays("2026-11-16", index * 7),
    );
    expect(dateTicks(mondays, MONTHS, 12)).toHaveLength(5);
  });

  it("thins ticks to what fits", () => {
    const long = Array.from({ length: 180 }, (_, index) =>
      addDays("2026-06-19", index),
    );
    expect(dateTicks(long, MONTHS, 3).length).toBeLessThanOrEqual(4);
  });
});

describe("fatigue and speed", () => {
  it("turns flag counts into rates per 100 cases and drops empty buckets", () => {
    const points = fatiguePoints(
      [
        {
          fromMinute: 0,
          reads: 50,
          medianActiveMs: 420_000,
          flagged: 3,
          reopened: 1,
          lateralityFlags: 2,
          validationFailures: 0,
          aiSuggestionsAccepted: 0,
          conflicts: 0,
        },
        {
          fromMinute: 30,
          reads: 0,
          medianActiveMs: 0,
          flagged: 0,
          reopened: 0,
          lateralityFlags: 0,
          validationFailures: 0,
          aiSuggestionsAccepted: 0,
          conflicts: 0,
        },
      ],
      30,
    );
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({
      fromMinute: 0,
      toMinute: 30,
      minutes: 7,
    });
    expect(points[0].rates).toEqual({
      reopened: 2,
      laterality: 4,
      validation: 0,
    });
  });

  it("orders the speed curve by hour in minutes per case", () => {
    expect(
      speedPoints([
        { hour: 14, reads: 4, medianActiveMs: 540_000, p90ActiveMs: 720_000 },
        { hour: 9, reads: 4, medianActiveMs: 420_000, p90ActiveMs: 600_000 },
        { hour: 10, reads: 0, medianActiveMs: 0, p90ActiveMs: 0 },
      ]).map((point) => [point.hour, point.minutes, point.p90Minutes]),
    ).toEqual([
      [9, 7, 10],
      [14, 9, 12],
    ]);
  });
});

describe("the day's stretches", () => {
  it("places stretches and breaks at local clock time in the reader's zone", () => {
    expect(localMinutes("2026-12-16T08:30:00Z", "Europe/Berlin")).toBe(570);
    const segments = daySegments(
      [
        {
          boutId: "a",
          startedAt: "2026-12-16T07:00:00Z",
          endedAt: "2026-12-16T09:00:00Z",
          activeMs: 6_000_000,
          reads: 12,
        },
        {
          boutId: "b",
          startedAt: "2026-12-16T09:40:00Z",
          endedAt: "2026-12-16T11:00:00Z",
          activeMs: 4_000_000,
          reads: 9,
        },
      ],
      [
        {
          startedAt: "2026-12-16T09:00:00Z",
          endedAt: "2026-12-16T09:40:00Z",
          durationMs: 2_400_000,
        },
      ],
      "UTC",
    );
    expect(
      segments.map((segment) => [segment.kind, segment.from, segment.to]),
    ).toEqual([
      ["bout", 420, 540],
      ["break", 540, 580],
      ["bout", 580, 660],
    ]);
  });

  it("ticks the continuous-work axis every half hour, every hour on long stretches, and clock hours", () => {
    expect(minuteTicks(90).map((tick) => tick.value)).toEqual([0, 30, 60, 90]);
    expect(minuteTicks(300).map((tick) => tick.value)).toEqual([
      0, 60, 120, 180, 240, 300,
    ]);
    expect(hourTicks(7, 13).map((tick) => tick.label)).toEqual([
      "07:00",
      "09:00",
      "11:00",
      "13:00",
    ]);
  });

  it("widens the day frame to work outside the usual hours", () => {
    expect(dayFrame(7, 19, [600])).toEqual([7, 19]);
    expect(dayFrame(7, 19, [380, 1230])).toEqual([6, 21]);
  });
});

describe("factors, headline numbers and requests", () => {
  it("orders groups naturally and keeps unknown ones last", () => {
    const group = (name: string) => ({
      group: name,
      reads: 1,
      medianActiveMs: 1,
      p90ActiveMs: 1,
    });
    expect(
      orderGroups("priors", [
        group("3+"),
        group("1"),
        group("other"),
        group("0"),
      ]).map((entry) => entry.group),
    ).toEqual(["0", "1", "3+", "other"]);
    expect(
      orderGroups("age", [group("75+"), group("<40"), group("60-74")]).map(
        (entry) => entry.group,
      ),
    ).toEqual(["<40", "60-74", "75+"]);
  });

  it("fills the meter to today and marks the median inside the same scale", () => {
    const comparison = compare(31, 36);
    expect(comparison.delta).toBe(-5);
    expect(comparison.fill).toBeLessThan(comparison.mark);
    expect(comparison.mark).toBeLessThan(1);
    expect(compare(0, 0)).toMatchObject({ fill: 0, mark: 0 });
  });

  it("asks each sub-screen for exactly what it draws", () => {
    expect(sectionRequests("overview", "week", "2026-12-16", "month")).toEqual([
      { kind: "summary", key: "week" },
      { kind: "daily", key: "week" },
      { kind: "heatmap", key: "week" },
    ]);
    expect(sectionRequests("today", "6months", "2026-12-16", "month")).toEqual([
      { kind: "summary", key: "today" },
      { kind: "bouts", key: "2026-12-16" },
      { kind: "speed", key: "today" },
      { kind: "typicalSpeed", key: "month" },
    ]);
  });
});
