/**
 * @file Voice undo of a layout change: "undo that" shows the pane the last phrase closed.
 *
 * Around the chain: the layout is the reader's own, kept for the user across browsers; hiding the
 * worklist hides it in every browser of the user, so this test runs with the exclusive tests.
 *
 * Breaks when undo stops putting a closed pane back.
 */
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";
import { installScriptedSpeech, isListening, say } from "@/e2e/support/speech";

/**
 * "Hide the worklist" hides it and "undo that" shows it again. A misheard layout phrase
 * must be one word away from being undone.
 *
 * Fails when undo by voice does not bring the closed pane back.
 */
test("undoes the last phrase", async ({ page, workspace }) => {
  await installScriptedSpeech(page);
  await workspace.openCase(caseOwnedBy("voice"));
  await workspace.startListening();
  await expect.poll(() => isListening(page)).toBe(true);
  await say(page, "hide the worklist");
  await expect(workspace.pane("worklist")).toBeHidden();
  await say(page, "undo that");
  await expect(workspace.pane("worklist")).toBeVisible();
});
