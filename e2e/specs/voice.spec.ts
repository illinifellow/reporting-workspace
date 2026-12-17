/**
 * @file Voice, with a scripted recogniser in place of the browser's (`support/speech.ts`) and the
 * suite's stand-in planner for phrases the grammar does not know: a spoken command runs, dictation
 * writes into the report at the cursor, and an ambiguous request asks "Which one?" and runs the
 * picked choice.
 *
 * Around the chain: voice is a second way to drive the same steps (open, read, dictate). The tests
 * prove that a spoken step does what the pressed one does.
 *
 * Breaks when heard commands stop running, dictated words stop reaching the report, or the
 * workspace stops asking when a request has several meanings.
 */
import type { Page } from "@playwright/test";
import { caseOwnedBy, E2E_CONFIG } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";
import { installScriptedSpeech, isListening, say } from "@/e2e/support/speech";
import type { Workspace } from "@/e2e/support/workspace";

/** The tests speak into one case, one after the other. */
test.describe.configure({ mode: "default" });

/**
 * Opens the voice test's case with the voice pane shown and starts listening.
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

/** "next slice" moves the viewer one slice on, and the voice log says it is done. */
test("runs a spoken command", async ({ page, workspace }) => {
  await startListening(page, workspace);
  await workspace.waitForImages();
  const before = await sliceOf(workspace);
  await say(page, "next slice");
  await expect
    .poll(() => sliceOf(workspace), { timeout: E2E_CONFIG.timeouts.viewer })
    .toBe(before + 1);
  await expect(workspace.paneBody("voice")).toContainText("Next slice");
});

/** In dictation, speech is written into the report where the cursor is. */
test("dictates into the report", async ({ page, workspace, api }) => {
  await startListening(page, workspace);
  await workspace.typeAtEnd(" ");
  await say(page, "dictation mode");
  await expect(workspace.paneBody("voice")).toContainText("Dictation");
  const phrase = `dictated words number ${Date.now() % 1000}`;
  await say(page, phrase);
  await expect(workspace.editor).toContainText(new RegExp(phrase, "i"));
  const row = await api.caseOf(caseOwnedBy("voice"));
  await expect
    .poll(async () =>
      JSON.stringify(
        (await api.caseDetail(row.id)).report.document,
      ).toLowerCase(),
    )
    .toContain(phrase);
  await say(page, "command mode");
  await expect(workspace.paneBody("voice")).toContainText("Command");
});

/** A request with several meanings asks which one; the picked choice runs. */
test("asks which one when a request is ambiguous", async ({
  page,
  workspace,
  models,
}) => {
  await startListening(page, workspace);
  await workspace.waitForImages();
  const before = await sliceOf(workspace);
  models.planNext({
    steps: [],
    question: {
      text: "Which one?",
      choices: [
        {
          label: "Show the level labels",
          steps: [{ commandId: "viewer.levels.show", args: {} }],
        },
        {
          label: "Go one slice on",
          steps: [{ commandId: "viewer.nextSlice", args: {} }],
        },
      ],
    },
  });
  await say(page, "move the picture along a little");
  const voice = workspace.paneBody("voice");
  await expect(voice).toContainText("Which one?");
  await voice.getByRole("button", { name: /Go one slice on/ }).click();
  await expect
    .poll(() => sliceOf(workspace), { timeout: E2E_CONFIG.timeouts.viewer })
    .toBe(before + 1);
});
