/**
 * @file Voice: phrases said into the microphone run the workspace (Control) and write the report
 * (Dictate).
 *
 * Feature (beside the chain): voice, the hands-free way through steps 1 to 3.
 * What the radiologist does: turns the microphone on in the side bar, says "open <patient>", says
 * "dictate" and dictates a sentence at the caret, takes it back with "scratch that", says "control"
 * and "open the history".
 * What must hold: each phrase ends on the reader's pause and does what it says: the case opens,
 * the mode switches, the dictated words land at the caret in their written form ("L four five" →
 * "L4–L5") and reach the server, "scratch that" takes them out again, the history opens. All of it
 * on the workspace's own phrase knowledge: no phrase here may reach the planner (a language model).
 * What breaks this test: the microphone not opening, a phrase never ending on the pause, a phrase
 * not understood or sent to the planner, dictation that misses the caret or the server, a scratch
 * that leaves the words, a mode switch that does not take.
 *
 * The microphone hears a recorded clip (speech, then silence; `fixtures/voice/phrase.wav`), which
 * drives the level meter and so the end of each phrase; the words come from the recogniser
 * stand-in (`support/speech.ts`), since headless Chrome's speech service recognises nothing.
 */
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";
import { installSpeechStandIn, say } from "@/e2e/support/speech";

/** What the dictated phrase becomes in the report. */
const DICTATED = "disc bulge at L4–L5";

/**
 * @param text - Report text.
 * @returns How often the dictated words occur in it.
 */
const dictatedCount = (text: string): number => text.split(DICTATED).length - 1;

/**
 * Control opens a case by name, Dictate writes at the caret and "scratch that" takes it back,
 * Control opens the history: the voice path from the microphone to the workspace, with no
 * planner call. Fails when any phrase does not do what it says or reaches the planner.
 */
test("runs the workspace and writes the report by voice", async ({
  page,
  context,
  workspace,
  api,
}) => {
  await installSpeechStandIn(context);
  const planned: string[] = [];
  // Every phrase here is one the workspace knows by heart: a planner request is a failure, and is
  // stopped before it reaches the language model.
  await page.route("**/api/voice/plan", async (route) => {
    planned.push(route.request().postData() ?? "");
    await route.abort("blockedbyclient");
  });
  const patient = caseOwnedBy("featureVoice");
  const row = await api.caseOf(patient);
  await workspace.open();
  const microphone = workspace.rail.locator('[data-command="voice.listen"]');
  await microphone.click();
  await expect(microphone).toHaveAttribute("aria-pressed", "true");

  await test.step("Control: open the case by its patient's name", async () => {
    // Voice opens by name a case the worklist lists (its loaded pages); an unlisted name goes to
    // the planner. The reader names a patient he sees, so the list is scrolled to the case first.
    await workspace.scrollToCase(patient);
    await say(page, `open ${patient.toLowerCase()}`);
    await expect(page).toHaveURL(new RegExp(`/cases/${row.id}$`));
    await workspace.ensureCasePanes();
    await workspace.waitForReport();
  });

  await test.step("Dictate: the words land at the caret and reach the server", async () => {
    await say(page, "dictate");
    const before = dictatedCount(await workspace.editor.innerText());
    // The caret goes to the end of the report's last paragraph, where the dictation must land.
    await workspace.caretAtEnd();
    const lastParagraph = await workspace.editor
      .getByRole("paragraph")
      .last()
      .innerText();
    await say(page, "mild disc bulge at L four five period");
    await expect
      .poll(async () => dictatedCount(await workspace.editor.innerText()))
      .toBe(before + 1);
    await expect(workspace.editor.getByRole("paragraph").last()).toContainText(
      `${lastParagraph.trimEnd()} Mild ${DICTATED}.`,
    );
    await expect
      .poll(async () =>
        dictatedCount(
          JSON.stringify((await api.caseDetail(row.id)).report.document),
        ),
      )
      .toBe(before + 1);
    await say(page, "scratch that");
    await expect
      .poll(async () => dictatedCount(await workspace.editor.innerText()))
      .toBe(before);
    await expect
      .poll(async () =>
        dictatedCount(
          JSON.stringify((await api.caseDetail(row.id)).report.document),
        ),
      )
      .toBe(before);
  });

  await test.step("Control: open the history", async () => {
    await say(page, "control");
    await say(page, "open the history");
    await expect(
      workspace
        .pane("report")
        .getByRole("button", { name: /Latest/ })
        .first(),
    ).toBeVisible();
  });

  await microphone.click();
  await expect(microphone).toHaveAttribute("aria-pressed", "false");
  expect(planned, "phrases sent to the planner").toEqual([]);
});
