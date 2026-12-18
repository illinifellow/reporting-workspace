/**
 * @file The report's helpers: the written conclusion and the review's fixes.
 *
 * Step of the chain: 5 · check the report before signing.
 * What the radiologist does: presses Generate conclusion, then Review with AI, reads the remark in
 * Checks and presses Apply.
 * What must hold: the conclusion lands in the Conclusion section and on the server; the remark is
 * listed and Apply writes its replacement into the text and on the server. The helpers save time
 * beside the chain, never in it, so the language model is replaced by the suite's deterministic
 * stand-ins (`support/models.ts`) and only the path of a helper's result into the report is tested.
 * What breaks this test: a conclusion that never reaches the report or the server, a remark that
 * is not listed, an Apply that leaves the text or the saved version unchanged.
 */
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
