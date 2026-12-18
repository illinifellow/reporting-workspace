/**
 * @file Signing: the hold, Reopen, the next case, and the sign checks.
 *
 * Step of the chain: 6 · sign.
 * What the radiologist does: presses Sign, has second thoughts during the hold and presses Reopen,
 * signs again and goes on to the next case; tries to sign a report that lost its sections.
 * What must hold: Sign puts the case on hold with a countdown on Reopen, Reopen gives back an
 * editable draft, the next unread case opens by itself; a report failing the sign checks cannot be
 * signed and the reader is told why. The signature is what the clinic receives.
 * What breaks this test: a Sign that no longer holds the case, a countdown or Reopen gone, a
 * reopened report that stays locked, no next case after a signature, a report without its required
 * sections that can be signed.
 */
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";

/**
 * Sign → on hold with a countdown → Reopen → editable again → Sign → the next unread case opens.
 * The last step of the chain and the way back from a mistake: fails when Sign stops holding the
 * case, a reopened report stays locked, or the next case does not open after a signature.
 */
test("signs, reopens during the hold and signs again", async ({
  page,
  workspace,
  api,
}) => {
  const patient = caseOwnedBy("sign");
  const row = await workspace.openCase(patient);
  await workspace.typeAtEnd(" Signed by the end-to-end check.");
  await workspace.waitForSaved();
  await workspace.reportButton("Sign").click();
  await expect
    .poll(async () => (await api.caseOf(patient)).status)
    .toBe("on_hold");
  await expect(page).not.toHaveURL(new RegExp(`/cases/${row.id}$`));
  await page.goto(`/cases/${row.id}`);
  await workspace.waitForReport();
  const reopen = workspace.reportButton(/^Reopen · \d+:\d{2}$/);
  await expect(reopen).toBeVisible();
  const first = await reopen.innerText();
  await expect(reopen).not.toHaveText(first);
  await expect(workspace.editor).toHaveAttribute("contenteditable", "false");
  await reopen.click();
  await expect(workspace.reportButton("Sign")).toBeVisible();
  await expect(workspace.editor).toHaveAttribute("contenteditable", "true");
  await expect
    .poll(async () => (await api.caseOf(patient)).status)
    .toBe("draft");
  const unreadBefore = (await api.cases())
    .filter((entry) => entry.status === "unread")
    .map((entry) => entry.id);
  await workspace.reportButton("Sign").click();
  await expect
    .poll(async () => (await api.caseOf(patient)).status)
    .toBe("on_hold");
  await expect(page).toHaveURL(/\/cases\/[^/?#]+$/);
  await expect(page).not.toHaveURL(new RegExp(`/cases/${row.id}$`));
  const openedId = page.url().split("/cases/")[1];
  expect(unreadBefore).toContain(openedId);
  // Reopened during the hold, so the next run starts from an editable draft.
  await page.goto(`/cases/${row.id}`);
  await workspace.waitForReport();
  await workspace.reportButton(/^Reopen · \d+:\d{2}$/).click();
  await expect
    .poll(async () => (await api.caseOf(patient)).status)
    .toBe("draft");
});

/**
 * A report whose required sections are gone cannot be signed: Sign is disabled and says why, and
 * Undo brings the text back. Fails when a report without its required sections can be signed, or
 * the disabled Sign hides the reason in the status-bar hint.
 */
test("refuses to sign a report that fails the sign checks", async ({
  workspace,
  api,
}) => {
  const patient = caseOwnedBy("validation");
  await workspace.openCase(patient);
  const sign = workspace.reportButton("Sign");
  await expect(sign).toBeEnabled();
  await workspace.reportButton("Clear the report").click();
  await expect(workspace.editor.getByRole("heading")).toHaveCount(0);
  await expect(sign).toBeDisabled();
  await sign.hover();
  await expect(workspace.statusBar).toContainText(
    /needs a fix before it can be signed/,
  );
  await expect(workspace.reportButton(/things? to check/)).toBeVisible();
  expect((await api.caseOf(patient)).status).not.toBe("on_hold");
  await workspace.reportButton("Undo").click();
  await expect(workspace.editor.getByRole("heading").first()).toBeVisible();
  await expect(sign).toBeEnabled();
  // The restored report reaches the server before the browser closes, so the case keeps it.
  await workspace.waitForSaved();
  await expect
    .poll(async () => {
      const { id } = await api.caseOf(patient);
      return JSON.stringify((await api.caseDetail(id)).report.document);
    })
    .toContain('"heading"');
});
