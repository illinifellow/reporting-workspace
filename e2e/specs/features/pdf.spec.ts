/**
 * @file The report PDF: downloaded as a draft before signing and with its signature after.
 *
 * Feature (beside the chain): the document the clinic files, from steps 3 and 6.
 * What the radiologist does: downloads the PDF of a draft, signs, opens the signed case and
 * downloads its PDF again; then reopens it during the hold.
 * What must hold: both downloads are PDF files with at least one page; the draft carries no
 * signature; the signed one prints its Signature ID and the address where it is verified (the QR
 * code encodes that address).
 * What breaks this test: Download PDF that downloads nothing or something else than a PDF, a PDF
 * without pages, a draft that looks signed, a signed report whose PDF lacks the signature block.
 */
import type { Page } from "@playwright/test";
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";
import { readPdf, type PdfSummary } from "@/e2e/support/pdf";
import type { Workspace } from "@/e2e/support/workspace";

/**
 * Runs Download PDF from the command palette and reads the file the browser receives.
 *
 * @param page - The page.
 * @param workspace - Its workspace.
 * @returns What the PDF holds.
 */
const downloadPdf = async (
  page: Page,
  workspace: Workspace,
): Promise<PdfSummary> => {
  const download = page.waitForEvent("download");
  await workspace.runCommand("Download PDF");
  const file = await (await download).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of file) chunks.push(chunk as Buffer);
  return readPdf(Buffer.concat(chunks));
};

/**
 * Draft PDF before signing, signed PDF on hold after: both PDFs with pages, the signature block
 * only on the signed one. The case is reopened during the hold so the next run finds a draft.
 * Fails when a download is no PDF, has no pages, the draft carries a signature or the signed one
 * lacks its Signature ID or verification address.
 */
test("downloads the PDF before and after signing", async ({
  page,
  workspace,
  api,
}) => {
  // Two PDF renders, a signature and a reopen, each a server round of its own: on a busy server
  // they took past the ordinary test time (the signature alone 23 s, the reopen over 50 s).
  test.slow();
  const patient = caseOwnedBy("featurePdf");
  const row = await workspace.openCase(patient);

  await test.step("the draft's PDF has pages and no signature", async () => {
    const draft = await downloadPdf(page, workspace);
    expect(draft.isPdf).toBe(true);
    expect(draft.pages).toBeGreaterThan(0);
    expect(draft.text).not.toContain("Signature ID");
  });

  await test.step("the signed report's PDF carries its signature", async () => {
    await workspace.reportButton("Sign").click();
    await expect
      .poll(async () => (await api.caseOf(patient)).status)
      .toBe("on_hold");
    await page.goto(`/cases/${row.id}`);
    await workspace.ensureCasePanes();
    await workspace.waitForReport();
    await expect(workspace.reportButton(/^Reopen · \d+:\d{2}$/)).toBeVisible();
    const signed = await downloadPdf(page, workspace);
    expect(signed.isPdf).toBe(true);
    expect(signed.pages).toBeGreaterThan(0);
    const id = signed.text.match(
      /Signature ID: ([A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4})/,
    )?.[1];
    expect(id, "Signature ID printed in the PDF").toBeTruthy();
    expect(signed.text).toContain(`/verify/${id}`);
  });

  // Reopened during the hold, so the next run starts from an editable draft.
  await workspace.reportButton(/^Reopen · \d+:\d{2}$/).click();
  await expect
    .poll(async () => (await api.caseOf(patient)).status)
    .toBe("draft");
});
