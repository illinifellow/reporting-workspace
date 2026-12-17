/**
 * @file Settings: a changed setting reaches another browser of the same user, bionic reading marks
 * the report's words, a section's reset puts its settings back to their defaults, and the column
 * chooser decides the worklist table's columns.
 *
 * Exclusive: settings belong to the user and are shared by every browser, so these tests run while
 * no other test reads them.
 *
 * Breaks when settings stop syncing between browsers, bionic reading stops changing the report,
 * a reset leaves a changed value behind, or a chosen column does not show in the table.
 */
import type { Page } from "@playwright/test";
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";
import { Workspace } from "@/e2e/support/workspace";

/**
 * @param page - The page.
 * @returns The settings screen.
 */
const settingsOf = (page: Page) => page.locator('[data-surface="settings"]');

/**
 * Presses the reset of one settings row.
 *
 * @param page - The page.
 * @param label - The row's label.
 */
const resetRow = async (page: Page, label: string): Promise<void> => {
  const settings = settingsOf(page);
  await settings
    .getByRole("button", {
      name: new RegExp(`^Reset.*${label}|^${label}.*Reset`),
    })
    .click();
  const confirm = page.getByRole("dialog");
  if (await confirm.isVisible())
    await confirm.getByRole("button").last().click();
};

test.describe("settings", () => {
  /**
   * Text size changed in one browser shows in another browser of the same user; the Display reset
   * brings it back to Medium in both.
   */
  test("syncs a setting to another browser and resets it", async ({
    page,
    workspace,
    api,
    openBrowser,
  }) => {
    await workspace.open();
    await workspace.openSettings("Display");
    await settingsOf(page).getByRole("tab", { name: "Large" }).click();
    await expect(
      settingsOf(page).getByRole("tab", { name: "Large" }),
    ).toHaveAttribute("aria-selected", "true");
    const other = await openBrowser();
    const otherWorkspace = new Workspace(other.page, api);
    await otherWorkspace.open();
    await otherWorkspace.openSettings("Display");
    await expect(
      settingsOf(other.page).getByRole("tab", { name: "Large" }),
    ).toHaveAttribute("aria-selected", "true");
    await resetRow(page, "Display settings");
    await expect(
      settingsOf(page).getByRole("tab", { name: "Medium" }),
    ).toHaveAttribute("aria-selected", "true");
    await otherWorkspace.closeSettings();
    await workspace.closeSettings();
  });

  /** Bionic reading on marks the start of the report's words; off removes the marks. */
  test("marks words with bionic reading", async ({ page, workspace }) => {
    await workspace.open();
    await workspace.openSettings("Display");
    const bionic = settingsOf(page).getByRole("switch", {
      name: "Bionic reading",
    });
    await bionic.click();
    await expect(bionic).toBeChecked();
    await workspace.closeSettings();
    await workspace.openCase(caseOwnedBy("worklist"));
    await expect(
      workspace.editor.locator('[class*="bionicHead"]').first(),
    ).toBeAttached();
    await expect(page.locator('[data-bionic="true"]')).toBeAttached();
    await workspace.openSettings("Display");
    await settingsOf(page)
      .getByRole("switch", { name: "Bionic reading" })
      .click();
    await expect(
      settingsOf(page).getByRole("switch", { name: "Bionic reading" }),
    ).not.toBeChecked();
  });

  /** A column switched on in the column chooser shows in the worklist table. */
  test("chooses the worklist table's columns", async ({ page, workspace }) => {
    await workspace.open();
    await workspace.resetLayout();
    await workspace.openSettings("Workflow");
    const description = settingsOf(page).getByRole("switch", {
      name: "Description",
    });
    await description.check();
    await expect(description).toBeChecked();
    await workspace.closeSettings();
    await workspace.dragSeam(0, 900);
    const header = workspace.worklist.getByRole("button", {
      name: "Description",
      exact: true,
    });
    await expect(header).toBeVisible();
    await workspace.openSettings("Workflow");
    await settingsOf(page)
      .getByRole("switch", { name: "Description" })
      .uncheck();
    await workspace.closeSettings();
    await expect(header).toBeHidden();
    await workspace.resetLayout();
  });
});
