/**
 * @file Worklist: the tabs and their counts, search, sorting, loading in batches with stand-in rows,
 * and the switch between cards (narrow pane) and the table (wide pane).
 *
 * Exclusive: the tab, the sort and the pane width are the reader's view, kept for the user across
 * browsers, so these tests run while no other test reads the worklist.
 *
 * Breaks when a count disagrees with the server, search or sort stop narrowing or ordering the
 * list, the next batch arrives without its stand-in rows, or the pane width no longer picks the
 * view.
 */
import { expect, test } from "@/e2e/support/fixtures";

test.describe("worklist", () => {
  test.beforeEach(async ({ workspace }) => {
    await workspace.open();
    await workspace.resetLayout();
  });

  /** Every tab shows the server's count of its statuses, and picking one lists only those. */
  test("tabs show the server's counts", async ({ page, workspace, api }) => {
    const totals = await api.totals();
    const all = totals.unread + totals.draft + totals.on_hold + totals.signed;
    const tab = (name: string) =>
      page.getByRole("tab", { name: new RegExp(`^${name}`) });
    await expect(tab("Today")).toHaveText(new RegExp(`Today\\s*${all}`));
    await expect(tab("Drafts")).toHaveText(
      new RegExp(`Drafts\\s*${totals.draft}`),
    );
    await expect(tab("On hold")).toHaveText(
      new RegExp(`On hold\\s*${totals.on_hold}`),
    );
    await expect(tab("Signed")).toHaveText(
      new RegExp(`Signed\\s*${totals.signed}`),
    );
    await expect(workspace.pane("worklist")).toContainText(
      `${totals.unread} unread`,
    );
    await tab("Drafts").click();
    await expect(tab("Drafts")).toHaveAttribute("aria-selected", "true");
    await expect(workspace.caseButtons).toHaveCount(totals.draft);
    await tab("Today").click();
    await expect(workspace.caseButtons.first()).toBeVisible();
  });

  /** Search narrows the list by name or accession; clearing it brings the whole list back. */
  test("search finds by name and accession", async ({
    page,
    workspace,
    api,
  }) => {
    const target = await api.caseOf("Tom Cruise");
    const search = page.getByRole("searchbox", {
      name: "Search patients or accessions",
    });
    await search.fill("Cruise");
    await expect(workspace.caseButtons).toHaveCount(1);
    await expect(workspace.openButton("Tom Cruise")).toBeVisible();
    await search.fill(target.accession);
    await expect(workspace.caseButtons).toHaveCount(1);
    await search.fill("nobody-by-this-name");
    await expect(workspace.worklist).toContainText(
      "No cases match your search",
    );
    await search.fill("");
    await expect(workspace.caseButtons.nth(1)).toBeVisible();
  });

  /**
   * The list arrives in batches: scrolling to the end shows one stand-in row per case of the next
   * batch, then the cases themselves.
   */
  test("loads the next batch behind stand-in rows", async ({
    page,
    workspace,
    api,
  }) => {
    const total = (await api.cases()).length;
    test.skip(total <= 10, "the demo data fits in one batch");
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/api\/cases\?.*cursor=/, async (route) => {
      await held;
      await route.continue();
    });
    await expect(workspace.caseButtons).toHaveCount(10);
    await workspace.caseButtons.last().scrollIntoViewIfNeeded();
    await expect(
      workspace.worklist.locator("li[data-placeholder]"),
    ).toHaveCount(Math.min(10, total - 10));
    release();
    await expect(workspace.caseButtons).toHaveCount(Math.min(20, total));
    await expect(
      workspace.worklist.locator("li[data-placeholder]"),
    ).toHaveCount(0);
  });

  /**
   * A wide pane shows the table, whose headers sort the list both ways; a narrow one shows cards.
   */
  test("switches between cards and a sortable table", async ({
    page,
    workspace,
  }) => {
    const header = workspace.worklist.getByRole("button", {
      name: "Patient",
      exact: true,
    });
    await expect(header).toBeHidden();
    await workspace.dragSeam(0, 700);
    await expect(header).toBeVisible();
    const names = async () =>
      (await workspace.caseButtons.allInnerTexts()).map((name) => name.trim());
    await header.click();
    await expect
      .poll(async () => {
        const list = await names();
        return list.join("|") === [...list].sort().join("|");
      })
      .toBe(true);
    await header.click();
    await expect
      .poll(async () => {
        const list = await names();
        return list.join("|") === [...list].sort().reverse().join("|");
      })
      .toBe(true);
    await workspace.dragSeam(0, -700);
    await expect(header).toBeHidden();
    await expect(page.getByRole("list").first()).toBeVisible();
  });
});
