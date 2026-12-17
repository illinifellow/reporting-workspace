/**
 * @file Report versions across windows: the history shows what each save added and restores an
 * older version; a report changed in two browsers merges or asks which text to keep; a case open in
 * two tabs of one browser is editable in the newest tab only.
 *
 * Chain step: editing the report, under the conditions that threaten the text: a second browser, a
 * second tab, an older version brought back. The core chain holds when no edit is lost and only one
 * place writes at a time.
 *
 * Breaks when the history stops showing a version's added text, a restore keeps text of a later
 * version, edits made in two places lose either one silently, or two tabs can both write the same
 * report.
 */
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";
import { Workspace } from "@/e2e/support/workspace";

/**
 * The history shows what the latest saves added, and restoring the prefilled version takes the
 * later text away and records a restore on the server.
 */
test("restores an older version from the history", async ({
  workspace,
  api,
}) => {
  const row = await workspace.openCase(caseOwnedBy("history"));
  const added = `History check ${Date.now() % 100000}.`;
  await workspace.typeAtEnd(` ${added}`);
  await expect
    .poll(async () =>
      JSON.stringify((await api.caseDetail(row.id)).report.document),
    )
    .toContain(added);
  const report = workspace.pane("report");
  await workspace.reportButton("Version history").click();
  const rows = report.getByRole("button", { name: /\d+ words|Prefill/ });
  await expect(rows.first()).toBeVisible();
  await rows.first().click();
  await expect(report).toContainText("Viewing the version of");
  await expect(
    report.locator('[class*="inserted"]', { hasText: "History check" }).first(),
  ).toBeVisible();
  await report.getByRole("button", { name: /Prefill/ }).click();
  await report.getByRole("button", { name: "Restore this version" }).click();
  await expect(workspace.editor).not.toContainText(added);
  await expect
    .poll(async () => (await api.versions(row.id))[0]?.kind)
    .toBe("restore");
  await expect
    .poll(async () =>
      JSON.stringify((await api.caseDetail(row.id)).report.document),
    )
    .not.toContain(added);
});

/**
 * Two browsers edit different paragraphs of one report: the later save merges both, and the
 * server's latest version holds both texts.
 */
test("merges edits made in two browsers", async ({
  workspace,
  api,
  openBrowser,
  guard,
}) => {
  guard.allow("409");
  const patient = caseOwnedBy("conflict");
  const row = await workspace.openCase(patient);
  const other = await openBrowser();
  const otherWorkspace = new Workspace(other.page, api);
  await otherWorkspace.openCase(patient);
  const stamp = Date.now() % 100000;
  const here = `Edited here ${stamp}.`;
  const there = `Edited elsewhere ${stamp}.`;
  await otherWorkspace.editor.getByRole("paragraph").first().click();
  await other.page.keyboard.press("End");
  await other.page.keyboard.type(` ${there}`);
  await expect
    .poll(async () =>
      JSON.stringify((await api.caseDetail(row.id)).report.document),
    )
    .toContain(there);
  await workspace.typeAtEnd(` ${here}`);
  const dialog = workspace.page.getByRole("dialog", {
    name: "This report was edited in two places",
  });
  const merged = workspace.page.getByText(/merged/i).first();
  await expect(dialog.or(merged)).toBeVisible();
  if (await dialog.isVisible()) {
    await dialog.getByText("Keep the text in this window").click();
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect
      .poll(async () =>
        JSON.stringify((await api.caseDetail(row.id)).report.document),
      )
      .toContain(here);
  } else {
    await expect
      .poll(async () => {
        const document = JSON.stringify(
          (await api.caseDetail(row.id)).report.document,
        );
        return document.includes(here) && document.includes(there);
      })
      .toBe(true);
    await expect(workspace.editor).toContainText(there);
  }
});

/**
 * Opening the case in a second tab of the same browser takes it over: the first tab turns
 * read-only and says why; when the second tab closes, the first can write again.
 */
test("keeps a case editable in one tab only", async ({
  workspace,
  context,
  api,
}) => {
  const row = await workspace.openCase(caseOwnedBy("tabLock"));
  await expect(workspace.editor).toHaveAttribute("contenteditable", "true");
  const second = await context.newPage();
  const secondWorkspace = new Workspace(second, api);
  await second.goto(`/cases/${row.id}`);
  await secondWorkspace.waitForReport();
  await expect(secondWorkspace.editor).toHaveAttribute(
    "contenteditable",
    "true",
  );
  await expect(workspace.pane("report")).toContainText(
    "This case is being edited in another tab, so it is read-only here.",
  );
  await expect(workspace.editor).toHaveAttribute("contenteditable", "false");
  await second.close();
  await expect(workspace.editor).toHaveAttribute("contenteditable", "true");
});
