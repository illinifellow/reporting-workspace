/**
 * @file The report's helpers: Generate conclusion writes the Conclusion section from the latest
 * version, Review with AI lists remarks in Checks and Apply puts a remark's replacement into the
 * text, and Download PDF hands over the report as a PDF file. The language model is replaced by
 * the suite's deterministic stand-ins (`support/models.ts`).
 *
 * Chain step: preparing the report. The helpers save time and sit beside the chain, never in it:
 * the radiologist can type the same text and sign without them, so the language model is replaced
 * by stand-ins and these tests prove only that a helper's result reaches the report.
 *
 * Breaks when the conclusion stops reaching the report or the server's history, a review remark
 * cannot be applied, or the PDF download stops producing a PDF of the report.
 */
import fs from "node:fs";
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";
import { CONCLUSION_TEXT, REVIEW_PROBLEM } from "@/e2e/support/models";

/** The conclusion and the review write into one case, one after the other. */
test.describe.configure({ mode: "default" });

/**
 * Generate conclusion writes the stand-in conclusion into the Conclusion section, and the
 * server's latest version holds it. The radiologist signs what the server keeps, so a
 * conclusion shown on screen but never saved would be lost at signing.
 *
 * Fails when the button stops writing the conclusion into the report or the text never
 * reaches the server.
 */
test("generates the conclusion", async ({ workspace, api }) => {
  const row = await workspace.openCase(caseOwnedBy("assist"));
  await workspace.reportButton("Generate conclusion").click();
  await expect(workspace.editor).toContainText(CONCLUSION_TEXT);
  await expect
    .poll(async () =>
      JSON.stringify((await api.caseDetail(row.id)).report.document),
    )
    .toContain(CONCLUSION_TEXT);
});

/**
 * Review with AI lists the stand-in remark in Checks, and Apply writes its replacement into
 * the report and onto the server. A remark the radiologist accepts must change the report
 * that gets signed, not only the screen.
 *
 * Fails when the remark does not appear in Checks, Apply leaves the text unchanged, or the
 * applied text is not saved.
 */
test("applies a review remark", async ({ workspace, api }) => {
  const row = await workspace.openCase(caseOwnedBy("assist"));
  await workspace.reportButton("Review with AI").click();
  const report = workspace.pane("report");
  await expect(report).toContainText(REVIEW_PROBLEM);
  await report
    .getByRole("button", { name: "Apply", exact: true })
    .first()
    .click();
  await expect(workspace.editor).toContainText("(reviewed)");
  await expect
    .poll(async () =>
      JSON.stringify((await api.caseDetail(row.id)).report.document),
    )
    .toContain("(reviewed)");
});

/**
 * Download PDF hands over a real PDF file (a `.pdf` name, the `%PDF-` header and a body of
 * more than 2000 bytes). The radiologist uses it to send or keep the report outside the
 * workspace.
 *
 * Fails when the download does not start, the file is not a PDF, or it comes out empty.
 */
test("downloads the report as a PDF", async ({ page, workspace }) => {
  await workspace.openCase(caseOwnedBy("pdf"));
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    workspace.reportButton("Download PDF").click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
  const file = await download.path();
  const bytes = fs.readFileSync(file);
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  expect(bytes.length).toBeGreaterThan(2000);
});
