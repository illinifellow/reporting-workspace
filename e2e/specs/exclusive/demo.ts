/**
 * @file Demo reset from Settings → Data: a tester resets every case back to where the run started;
 * a radiologist sees the action unavailable and why.
 *
 * Around the chain: the reset prepares a demo, never a report. It rewrites every case and every
 * user's settings, so it runs last, after every other test, and undoes their work.
 *
 * Breaks when the reset stops restoring the cases' statuses, the worklist keeps showing the old
 * statuses after it, or a role without the right can start it.
 */
import fs from "node:fs";
import { seedStatusPath } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";
import { Workspace } from "@/e2e/support/workspace";

/**
 * A radiologist sees Reset demo data disabled, with a hint naming who can reset. The reset
 * rewrites every case and every user's settings, so only a tester may start it.
 *
 * Fails when the button is enabled for a radiologist or the hint gives no reason.
 */
test("withholds the reset from a radiologist", async ({ openBrowser, api }) => {
  const { page } = await openBrowser("radiologist");
  const workspace = new Workspace(page, api);
  await workspace.open();
  await workspace.openSettings("Data");
  const settings = page.locator('[data-surface="settings"]');
  const reset = settings.getByRole("button", { name: "Reset demo data" });
  await expect(reset).toBeDisabled();
  await expect(reset).toHaveAttribute("data-hint", /can reset the demo data/);
  await workspace.closeSettings();
});

/**
 * A tester's reset, confirmed in its dialog, brings every case back to its status at the
 * start of the run, and the worklist's Drafts count follows. Runs only with `E2E_RESET=1`:
 * the reset rewrites every case and every user's settings on the server.
 *
 * Fails when a case keeps a status from the run or the worklist still counts the old
 * statuses.
 */
test("resets the demo data", async ({ page, workspace, api }) => {
  test.skip(
    process.env.E2E_RESET !== "1",
    "the demo reset runs only with E2E_RESET=1",
  );
  const seed = JSON.parse(fs.readFileSync(seedStatusPath(), "utf8")) as Record<
    string,
    string
  >;
  await workspace.open();
  await workspace.openSettings("Data");
  const settings = page.locator('[data-surface="settings"]');
  await settings.getByRole("button", { name: "Reset demo data" }).click();
  const confirm = page.getByRole("dialog", { name: "Reset the demo data?" });
  await confirm.getByRole("button", { name: "Reset demo data" }).click();
  await expect(confirm).toBeHidden();
  await expect
    .poll(async () =>
      Object.fromEntries(
        (await api.cases()).map((row) => [row.patientName, row.status]),
      ),
    )
    .toEqual(seed);
  await workspace.closeSettings();
  const totals = await api.totals();
  await expect(page.getByRole("tab", { name: /^Drafts/ })).toHaveText(
    new RegExp(`Drafts\\s*${totals.draft}`),
  );
});
