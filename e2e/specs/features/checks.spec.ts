/**
 * @file Report checks: the laterality check marks sides that disagree, the AI review marks what it
 * would change, and a fix from Checks rewrites the text.
 *
 * Feature (beside the chain): the checks of step 5, before signing.
 * What the radiologist does: writes a sentence giving one level and structure both sides, opens
 * Checks and takes a fix; runs Review with AI and reads its remark on the marked text.
 * What must hold: the laterality check (no model) marks the sentence and lists the remark, its fix
 * rewrites the sentence and the mark goes; the review's remark is listed and its phrase is marked
 * in the text; a real review finishes with an answer.
 * What breaks this test: a contradiction left unmarked or unlisted, a fix that leaves the text, a
 * review remark without its mark, a review that never finishes.
 *
 * The language model is the suite's stand-in (`support/models.ts`) except in the last test, which
 * makes the one real review call of a run and checks only that it finishes, never its wording.
 */
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";
import { REVIEW_PROBLEM } from "@/e2e/support/models";

/** The checks share one case and run one after the other. */
test.describe.configure({ mode: "default" });

/** A clause giving L4–L5 foraminal narrowing as right and as left (`sentenceContradiction`). */
const CONTRADICTION =
  "L4-L5: right foraminal narrowing with left foraminal predominance.";

/**
 * The laterality check marks a sentence giving both sides, lists it in Checks, and "Keep left"
 * rewrites the sentence and clears the mark; Undo then takes both back. Fails when the
 * contradiction is not marked or listed, or the fix leaves the text as it was.
 */
test("marks a laterality contradiction and fixes it", async ({
  page,
  workspace,
  api,
}) => {
  const row = await workspace.openCase(caseOwnedBy("featureChecks"));
  const editor = workspace.editor;
  const documentText = async () =>
    JSON.stringify((await api.caseDetail(row.id)).report.document);
  const startText = await editor.innerText();
  const startDocument = await documentText();
  await workspace.caretAtEnd();
  await page.keyboard.press("Enter");
  await page.keyboard.insertText(CONTRADICTION);
  const paragraph = editor
    .getByRole("paragraph")
    .filter({ hasText: CONTRADICTION });
  const mark = paragraph.locator("[data-highlight]");
  await expect(mark.first()).toBeVisible();
  await workspace.reportButton(/things? to check/).click();
  const report = workspace.pane("report");
  await expect(report).toContainText("Both sides in one sentence");
  await report.getByRole("button", { name: "Keep left", exact: true }).click();
  const fixed = editor
    .getByRole("paragraph")
    .filter({ hasText: /^L4-L5: .*foraminal/ })
    .last();
  await expect(fixed).not.toContainText("right foraminal");
  await expect(fixed.locator("[data-highlight]")).toHaveCount(0);
  // Undo takes the fix and the added paragraph back (the page's undo history starts with this
  // test), so the case's report is left as it was.
  const undo = workspace.reportButton("Undo");
  await expect(async () => {
    if ((await editor.innerText()) !== startText) await undo.click();
    expect(await editor.innerText()).toBe(startText);
  }).toPass({ timeout: 30000 });
  await expect.poll(documentText).toBe(startDocument);
});

/**
 * Review with AI (the stand-in) lists its remark in Checks and marks the phrase it is about in the
 * text. Fails when the remark is not listed or its phrase is not marked.
 */
test("marks the text an AI review remarks on", async ({ workspace }) => {
  await workspace.openCase(caseOwnedBy("featureChecks"));
  await workspace.reportButton("Review with AI").click();
  await expect(workspace.pane("report")).toContainText(REVIEW_PROBLEM);
  await expect(
    workspace.editor.locator("[data-highlight]").first(),
  ).toBeVisible();
});

/**
 * One real review per run: the language model answers and the workspace says what it found,
 * whatever the wording. Fails when the review never finishes or fails.
 */
test("finishes a real AI review", async ({ context, workspace }) => {
  // The suite's stand-in is taken off this one route, so the review reaches the model.
  await context.unroute("**/api/cases/*/report/review");
  await workspace.openCase(caseOwnedBy("featureChecks"));
  await workspace.reportButton("Review with AI").click();
  // The status line says how the review ended: "Review done · …" or "The review couldn't run".
  await expect(workspace.statusBar).toContainText(
    /Review done · (nothing to change|\d+ checks?)|couldn't run/,
    { timeout: 180000 },
  );
  await expect(workspace.statusBar).toContainText("Review done");
});
