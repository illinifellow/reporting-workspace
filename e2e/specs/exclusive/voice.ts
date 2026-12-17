/**
 * @file Voice undo of a layout change: "undo that" shows the pane the last phrase closed. Runs
 * with the exclusive tests because hiding the worklist hides it in every browser of the user.
 *
 * Breaks when undo stops putting a closed pane back.
 */
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";
import { installScriptedSpeech, isListening, say } from "@/e2e/support/speech";

/** "Undo that" shows the pane the last phrase closed. */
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
