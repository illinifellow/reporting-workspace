/**
 * @file Report versions across windows: the history, a second browser, a second tab.
 *
 * Step of the chain: 3 · write the report, where the text is most at risk.
 * What the radiologist does: brings an older version back from the history, edits the same report
 * on two computers, opens the case in a second tab of one browser.
 * What must hold: the history shows what each save added and a restore takes later text out;
 * edits made in two places merge or the reader chooses which text to keep; of two tabs only one
 * writes, the first unless the other takes over. No edit is lost on the way to the signature.
 * What breaks this test: a version that no longer shows its added text, a restore that keeps text
 * of a later version, an edit lost without a word when two places write, two tabs both writing
 * the same report.
 */
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";
import { Workspace } from "@/e2e/support/workspace";

/**
 * The history shows what the latest save added (marked as inserted text), and restoring the
 * prefilled version takes that text out of the report and records a restore on the server.
 * The radiologist relies on it to undo a wrong turn without retyping the report.
 *
 * Fails when a version stops showing its added text, the restore leaves later text in the
 * report, or the server keeps no restore version.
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
  // The newest row of the history is marked Latest; its text is what the latest save added.
  const latest = report.getByRole("button", { name: /Latest/ }).first();
  await expect(latest).toBeVisible();
  await latest.click();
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
 * Two browsers edit different paragraphs of one report: the later save either merges both
 * texts on the server or asks which text to keep, and the kept text reaches the server. A
 * radiologist working from two computers never loses an edit without being asked.
 *
 * Fails when the second save overwrites the first without a merge or a question, or the
 * chosen text does not reach the server.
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
 * The tab that opened the case first keeps editing it; a second tab of the same browser turns
 * read-only, says why and offers "Edit here instead". Taking over makes the second tab the editor
 * and the first read-only; once the second tab closes, the first writes again. Two tabs writing one
 * report would overwrite each other's saves.
 *
 * Fails when both tabs are editable at once, the read-only tab gives no reason, the take-over does
 * not move the editing, or the first tab stays read-only after the second is gone.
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
  // The case's panes of the second tab go behind a veil whose card says why and offers the take-over.
  const veil = secondWorkspace
    .pane("report")
    .getByRole("status")
    .filter({ hasText: "Open in another tab" });
  await expect(veil).toContainText("This case is being edited in another tab.");
  await expect(secondWorkspace.editor).toHaveAttribute(
    "contenteditable",
    "false",
  );
  await expect(workspace.editor).toHaveAttribute("contenteditable", "true");
  await veil.getByRole("button", { name: "Edit here instead" }).click();
  await expect(secondWorkspace.editor).toHaveAttribute(
    "contenteditable",
    "true",
  );
  await expect(workspace.editor).toHaveAttribute("contenteditable", "false");
  await second.close();
  await expect(workspace.editor).toHaveAttribute("contenteditable", "true");
});
