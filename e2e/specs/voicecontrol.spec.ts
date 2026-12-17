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

/**
 * "Sign the report" asks for a spoken yes first, and "no" withdraws the question with the
 * report unsigned. Signing cannot be taken back, so a misheard phrase must never sign.
 *
 * Fails when voice signs without asking, the question does not go away on no, or the report
 * is signed after no.
 */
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

/**
 * "Go to slice three, no, four" ends on slice four. People correct themselves while
 * talking, and the viewer must follow the correction, not the slip.
 *
 * Fails when the viewer lands on three or on neither.
 */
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

/**
 * With the planner unreachable, a phrase only the planner knows is marked not understood
 * with the reason ("can't be reached right now"), while "next slice" still moves the
 * viewer. Degraded condition: the model service is down; voice keeps the phrases it knows
 * by itself, so reading the case hands-free still works.
 *
 * Fails when the lost planner silences the local phrases or the reader gets no reason for
 * the phrase that did nothing.
 */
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
