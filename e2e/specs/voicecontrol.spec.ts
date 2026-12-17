/**
 * @file Voice control under real speech, with the scripted recogniser (`support/speech.ts`) and the
 * suite's stand-in planner: a command that cannot be taken back waits for a spoken yes, a phrase
 * that corrects itself runs as corrected, and with the planner unreachable the local phrases keep
 * working while the rest is marked not understood with the reason.
 *
 * Resilience: the condition imposed in the last test is an unreachable planner. Voice must keep the
 * phrases it knows by itself, so a broken model service never takes the hands-free chain away;
 * signing by voice still waits for a spoken yes.
 *
 * Breaks when signing by voice stops asking first, "slice three, no, four" goes to three, or a lost
 * connection to the planner silences the phrases voice knows by itself.
 */
import type { Page } from "@playwright/test";
import { caseOwnedBy, E2E_CONFIG } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";
import { installScriptedSpeech, isListening, say } from "@/e2e/support/speech";
import type { Workspace } from "@/e2e/support/workspace";

/** The tests speak into one case, one after the other. */
test.describe.configure({ mode: "default" });

/**
 * Opens the voice case with the Voice pane shown and starts listening.
 *
 * @param page - The page.
 * @param workspace - The workstation.
 */
const startListening = async (
  page: Page,
  workspace: Workspace,
): Promise<void> => {
  await installScriptedSpeech(page);
  await workspace.openCase(caseOwnedBy("voice"));
  await workspace.startListening();
  await expect.poll(() => isListening(page)).toBe(true);
};

/**
 * @param workspace - The workstation.
 * @returns The slice number the viewer title shows.
 */
const sliceOf = async (workspace: Workspace): Promise<number> =>
  Number(/image (\d+)\//.exec(await workspace.viewerTitle.innerText())?.[1]);

/** "Sign the report" asks first; "no" leaves the report as it was. */
test("asks before signing and takes no for an answer", async ({
  page,
  workspace,
}) => {
  await startListening(page, workspace);
  await say(page, "sign the report");
  const voice = workspace.paneBody("voice");
  await expect(voice).toContainText("Please confirm");
  await expect(voice).toContainText(/Sign the report\?/i);
  await say(page, "no");
  await expect(voice).not.toContainText("Please confirm");
  await expect(workspace.reportButton("Sign")).toBeEnabled();
});

/** A phrase that corrects itself goes where it was corrected to. */
test("runs a self-corrected phrase as corrected", async ({
  page,
  workspace,
}) => {
  await startListening(page, workspace);
  await workspace.waitForImages();
  await say(page, "go to slice three, no, four");
  await expect
    .poll(() => sliceOf(workspace), { timeout: E2E_CONFIG.timeouts.viewer })
    .toBe(4);
});

/** Without the planner, local phrases still run and a planner phrase says why it did nothing. */
test("keeps the local phrases working when the planner is unreachable", async ({
  page,
  workspace,
  guard,
}) => {
  // The planner request this test cuts off fails on purpose.
  guard.allow("/api/voice/plan");
  await startListening(page, workspace);
  await workspace.waitForImages();
  await page.route("**/api/voice/plan", (route) =>
    route.abort("internetdisconnected"),
  );
  await say(page, "move the picture along a little");
  const voice = workspace.paneBody("voice");
  await expect(voice).toContainText("We didn't understand this.");
  await expect(page.getByText(/can't be reached right now/)).toBeVisible();
  const before = await sliceOf(workspace);
  await say(page, "next slice");
  await expect
    .poll(() => sliceOf(workspace), { timeout: E2E_CONFIG.timeouts.viewer })
    .toBe(before + 1);
});
