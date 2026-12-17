/**
 * @file The workspace's tools around the panes: the command palette finds and runs a command,
 * keyboard shortcuts open and close screens, and every Stats screen renders its charts.
 *
 * Around the chain: these tools speed the radiologist up but no step of the chain needs them. A
 * failure here is a broken convenience, never a blocked report.
 *
 * Breaks when the palette stops listing or running commands, a default shortcut stops working, or
 * a Stats screen fails to load or draws no chart.
 */
import { expect, test } from "@/e2e/support/fixtures";

/** Stats screens, by the name the Stats sidebar shows. */
const STATS_SCREENS = [
  "Today",
  "Speed",
  "Second looks",
  "Reporting",
  "Workload",
];

/**
 * The palette (⌘K) lists commands by title, Escape closes it, and a picked command runs
 * (here it shows the stats). The palette is the radiologist's fastest way to any action
 * without the mouse.
 *
 * Fails when ⌘K does not open the palette, typing does not find the command, Escape leaves
 * it open, or the picked command does nothing.
 */
test("runs a command from the palette", async ({ page, workspace }) => {
  await workspace.open();
  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("dialog");
  await expect(palette).toBeVisible();
  await page.keyboard.type("stats");
  await expect(
    palette.getByRole("option", { name: /Show or hide your stats/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
  await workspace.runCommand("Show or hide your stats");
  await expect(page.locator('[data-surface="stats"]')).toBeVisible();
});

/**
 * ⌘, opens Settings with its sections and Escape returns to the workspace with its cases.
 * A shortcut that opens a screen and cannot leave it would trap the reader away from work.
 *
 * Fails when the shortcut stops opening Settings or Escape no longer brings the workspace
 * back.
 */
test("opens and leaves settings from the keyboard", async ({
  page,
  workspace,
}) => {
  await workspace.open();
  await page.keyboard.press("ControlOrMeta+Comma");
  const settings = page.locator('[data-surface="settings"]');
  await expect(settings).toBeVisible();
  await expect(
    settings.getByRole("navigation", { name: "Settings sections" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
  await expect(workspace.caseButtons.first()).toBeVisible();
});

/**
 * Every Stats screen opens under its own heading, loads its numbers and draws at least one
 * chart. The radiologist reads their own pace and workload there.
 *
 * Fails when a screen does not open, shows a loading error, or draws no chart.
 */
test("renders every stats screen", async ({ page, workspace }) => {
  await workspace.open();
  await workspace.rail
    .getByRole("button", { name: "Stats", exact: true })
    .click();
  const stats = page.locator('[data-surface="stats"]');
  const sections = stats.getByRole("navigation", { name: "Stats sections" });
  for (const screen of STATS_SCREENS) {
    await sections.getByRole("button", { name: screen, exact: true }).click();
    await expect(stats.getByRole("heading", { level: 1 })).toHaveText(screen);
    await expect(stats.getByRole("img").first()).toBeVisible();
    await expect(stats).not.toContainText("could not be loaded");
  }
});
