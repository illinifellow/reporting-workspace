/**
 * @file Demo reset from Settings → Data: a tester resets every case back to where the run started;
 * a radiologist sees the action unavailable and why. Runs last: it undoes every other test's work.
 *
 * Breaks when the reset stops restoring the cases' statuses, the worklist keeps showing the old
 * statuses after it, or a role without the right can start it.
 */
import fs from "node:fs";
import { seedStatusPath } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";
import { Workspace } from "@/e2e/support/workspace";

/** A radiologist sees Reset demo data unavailable, with the reason. */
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
 * A tester's reset brings every case back to its status at the start, and the worklist shows it.
 * Runs only with `E2E_RESET=1`: the reset rewrites every case on the server.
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
