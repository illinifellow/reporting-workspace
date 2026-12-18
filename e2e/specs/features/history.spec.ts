/**
 * @file Version history: every save is a version, each version shows what it changed, and an older
 * version comes back whole.
 *
 * Feature (beside the chain): the history of step 3, the way back from a wrong turn.
 * What the radiologist does: writes two additions one after the other, opens Version history,
 * picks the version of the first addition, reads what it changed and restores it.
 * What must hold: each addition gets its own version, listed newest first with an excerpt of the
 * change; the picked version shows its addition marked as inserted and lacks the later one; the
 * restore puts that version's text back (the first addition stays, the second goes) in the editor
 * and on the server, recorded as a restore.
 * What breaks this test: a save without a version, a version list without the change, a preview
 * that marks nothing or shows later text, a restore that brings back the wrong version or never
 * reaches the server.
 */
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";

/**
 * Two additions become two versions; the first one's preview marks its addition and lacks the
 * second; restoring it keeps the first addition and drops the second, on screen and on the server.
 */
test("lists versions, shows a version's change and restores it", async ({
  page,
  workspace,
  api,
}) => {
  const row = await workspace.openCase(caseOwnedBy("featureHistory"));
  const stamp = Date.now() % 1000000;
  const first = `First addition ${stamp}.`;
  const second = `Second addition ${stamp}.`;
  const documentText = async () =>
    JSON.stringify((await api.caseDetail(row.id)).report.document);
  const startSeq = (await api.caseDetail(row.id)).report.seq;

  await test.step("two additions become two versions", async () => {
    await workspace.caretAtEnd();
    await page.keyboard.insertText(` ${first}`);
    await expect.poll(documentText).toContain(first);
    const firstSeq = (await api.caseDetail(row.id)).report.seq;
    expect(firstSeq).toBeGreaterThan(startSeq);
    await page.keyboard.insertText(` ${second}`);
    await expect.poll(documentText).toContain(second);
    expect((await api.caseDetail(row.id)).report.seq).toBeGreaterThan(firstSeq);
  });

  const report = workspace.pane("report");
  await test.step("the history shows each version's change", async () => {
    await workspace.reportButton("Version history").click();
    const latest = report.getByRole("button", { name: /Latest/ }).first();
    await expect(latest).toContainText(String(stamp));
    await expect(latest).toContainText("Second addition");
    const firstRow = report
      .getByRole("button")
      .filter({ hasText: `First addition ${stamp}` })
      .first();
    await firstRow.click();
    await expect(report).toContainText("Viewing the version of");
    await expect(
      report
        .locator('[class*="inserted"]', { hasText: "First addition" })
        .first(),
    ).toBeVisible();
    // The version's text lacks the later addition (the history rows still name it, as excerpts).
    await expect(
      report.getByRole("paragraph").filter({ hasText: second }),
    ).toHaveCount(0);
  });

  await test.step("restoring brings that version back", async () => {
    await report.getByRole("button", { name: "Restore this version" }).click();
    await expect(workspace.editor).toContainText(first);
    await expect(workspace.editor).not.toContainText(second);
    await expect
      .poll(async () => (await api.versions(row.id))[0]?.kind)
      .toBe("restore");
    const restored = await documentText();
    expect(restored).toContain(first);
    expect(restored).not.toContain(second);
  });
});
