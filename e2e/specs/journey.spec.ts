/**
 * @file One ordinary case read from start to finish, the way a radiologist works through it, in a
 * single test whose steps carry the reader's own words.
 *
 * Step of the chain: the whole chain, 1 to 6, in one pass.
 * What the radiologist does: starts from the signed-in workstation, finds the case in the
 * worklist, opens it, reads the patient sheet and the clinical history, looks at the target and a
 * prior in the viewer, writes the findings, has the conclusion written, adds a key image from a
 * viewport, lets the review check the report and applies its fix, signs, and moves on to the next
 * unread case.
 * What must hold: every step shows what the reader needs to take the next one, every change
 * reaches the server before the signature, and the signature puts the case on hold and opens the
 * next unread case.
 * What breaks this test: any step of the chain that stops answering the reader, even when each
 * step still passes on its own in the numbered specs; a text, key image or fix shown on screen but
 * missing from the version the server keeps; a signature that leaves the case in the queue.
 *
 * The case is put back into an editable draft at the end (Reopen during the hold), so the next run
 * starts from the same state.
 */
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";
import { CONCLUSION_TEXT, REVIEW_PROBLEM } from "@/e2e/support/models";

/** The case of the journey: a target with priors. */
const PATIENT = caseOwnedBy("journey");

interface Detail {
  patient: { displayName: string };
  target: { accession: string; studyInstanceUid: string };
  priors: { accession: string }[];
}

/**
 * The radiologist's ordinary case, worklist to signature. Each step asserts what the reader must
 * see before going on, and the server's latest version is checked before the signature.
 */
test("reads, reports and signs an ordinary case from start to finish", async ({
  page,
  workspace,
  api,
}) => {
  const row = await api.caseOf(PATIENT);
  const detail = (await api.caseDetail(row.id)) as unknown as Detail;
  const serverText = async () =>
    JSON.stringify((await api.caseDetail(row.id)).report.document);
  const findings = `Journey findings ${Date.now() % 100000}: no new compression of the canal.`;

  await test.step("I am signed in and the worklist shows my cases", async () => {
    await workspace.open();
    await expect(workspace.caseButtons.first()).toBeVisible();
  });

  await test.step("I find the case in the worklist", async () => {
    await expect(workspace.openButton(PATIENT)).toBeVisible();
    await expect(workspace.openButton(PATIENT)).toHaveText(
      detail.patient.displayName,
    );
  });

  await test.step("I open it", async () => {
    await workspace.openButton(PATIENT).click();
    await expect(page).toHaveURL(new RegExp(`/cases/${row.id}$`));
    await workspace.ensureCasePanes();
    await workspace.waitForReport();
  });

  await test.step("I read the patient sheet and the clinical history", async () => {
    const sheet = page.getByRole("region", {
      name: "Patient details of the open case",
    });
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText("Date of birth");
    await expect(sheet).toContainText("Clinical history");
    await expect(sheet).toContainText(detail.target.accession);
    await expect(
      sheet.getByRole("button", { name: "Show or hide Clinical history" }),
    ).toHaveAttribute("aria-expanded", "true");
  });

  await test.step("I look at the target and a prior in the viewer", async () => {
    await workspace.waitForImages();
    const viewer = workspace.paneBody("viewer");
    const overlayOf = (accession: string) =>
      viewer
        .locator('[data-cy^="viewport-overlay-"]')
        .filter({ hasText: accession.slice(0, 7) });
    await expect(overlayOf(detail.target.accession).first()).toBeVisible();
    expect(detail.priors.length).toBeGreaterThan(0);
    const prior = overlayOf(detail.priors[0].accession);
    // Compare is the user's setting: it is turned on for the look and put back as it was.
    const wasOn = await workspace.comparing();
    await workspace.setComparing(true);
    await expect(prior.first()).toBeVisible();
    if (!wasOn) {
      await workspace.setComparing(false);
      await expect(prior).toHaveCount(0);
    }
  });

  await test.step("I write the findings", async () => {
    // A paragraph of its own under the Findings heading: the report may already end with a
    // Conclusion, which Generate conclusion replaces whole.
    await workspace.editor
      .getByRole("heading", { name: "Findings", exact: true })
      .click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type(findings);
    await workspace.waitForSaved();
    await expect.poll(serverText).toContain(findings);
  });

  await test.step("I have the conclusion written from my findings", async () => {
    await workspace.reportButton("Generate conclusion").click();
    await expect(workspace.editor).toContainText(CONCLUSION_TEXT);
    await expect.poll(serverText).toContain(CONCLUSION_TEXT);
  });

  await test.step("I add a key image from a viewport", async () => {
    const viewport = workspace
      .paneBody("viewer")
      .locator("[data-viewportid]")
      .first();
    await viewport.hover();
    await viewport.getByRole("button", { name: "Add key image" }).click();
    await workspace.waitForSaved();
    await expect.poll(serverText).toContain('"keyImage"');
  });

  await test.step("I let the review check the report and apply its fix", async () => {
    await workspace.reportButton("Review with AI").click();
    const report = workspace.pane("report");
    await expect(report).toContainText(REVIEW_PROBLEM);
    await report
      .getByRole("button", { name: "Apply", exact: true })
      .first()
      .click();
    await expect(workspace.editor).toContainText("(reviewed)");
    await expect.poll(serverText).toContain("(reviewed)");
  });

  await test.step("The server holds everything I am about to sign", async () => {
    const saved = await serverText();
    for (const part of [findings, CONCLUSION_TEXT, '"keyImage"', "(reviewed)"])
      expect(saved).toContain(part);
  });

  await test.step("I sign, the case leaves my queue and the next one opens", async () => {
    const unreadBefore = (await api.cases())
      .filter((entry) => entry.status === "unread")
      .map((entry) => entry.id);
    const sign = workspace.reportButton("Sign");
    await expect(sign).toBeEnabled();
    await sign.click();
    await expect
      .poll(async () => (await api.caseOf(PATIENT)).status)
      .toBe("on_hold");
    await expect(page).toHaveURL(/\/cases\/[^/?#]+$/);
    await expect(page).not.toHaveURL(new RegExp(`/cases/${row.id}$`));
    expect(unreadBefore).toContain(page.url().split("/cases/")[1]);
  });

  await test.step("The case is reopened for the next run", async () => {
    await page.goto(`/cases/${row.id}`);
    await workspace.waitForReport();
    await workspace.reportButton(/^Reopen · \d+:\d{2}$/).click();
    await expect(workspace.reportButton("Sign")).toBeVisible();
    await expect
      .poll(async () => (await api.caseOf(PATIENT)).status)
      .toBe("draft");
  });
});
