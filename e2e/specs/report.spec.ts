/**
 * @file The report editor: the prefilled draft, saving as the reader types, the Latin-only
 * filter, headings and bold.
 *
 * Step of the chain: 3 · write the report.
 * What the radiologist does: edits the prefilled draft, types findings without ever pressing Save,
 * adds a section heading from the palette and makes a word bold.
 * What must hold: the draft opens with its sections, every change reaches the server as a new
 * version, letters outside Latin are refused with a reason, formatting changes the document's
 * structure. This is the text the radiologist signs.
 * What breaks this test: a case that opens with an empty or foreign text, typed text that never
 * becomes a version, a stray keyboard layout getting letters into the report, formatting that
 * stays on screen only.
 */
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";

/** The case these tests write in. */
const PATIENT = caseOwnedBy("report");

/** The tests write into one case, one after the other. */
test.describe.configure({ mode: "default" });

test.describe("report editor", () => {
  /**
   * The report opens prefilled with its sections, marked as a prefilled draft. The radiologist edits
   * the draft rather than typing from nothing; fails when a case opens with an empty or foreign text.
   */
  test("opens the prefilled report", async ({ workspace, api }) => {
    const row = await workspace.openCase(PATIENT);
    for (const section of ["Exam", "History", "Findings", "Conclusion"])
      await expect(
        workspace.editor.getByRole("heading", { name: section, exact: true }),
      ).toBeVisible();
    const versions = await api.versions(row.id);
    expect(versions.at(-1)?.kind).toBe("prefill");
  });

  /**
   * Typed text is saved without a Save button: a new version holds it and the case is a draft. The
   * radiologist never presses Save, so fails when typed text does not reach the server as a version.
   */
  test("saves typed text as a new version", async ({ workspace, api }) => {
    const row = await workspace.openCase(PATIENT);
    const before = (await api.versions(row.id)).length;
    const marker = `Autosave check ${Date.now()}.`;
    await workspace.typeAtEnd(` ${marker}`);
    await workspace.waitForSaved();
    await expect
      .poll(async () => (await api.versions(row.id)).length)
      .toBeGreaterThan(before);
    const detail = await api.caseDetail(row.id);
    expect(JSON.stringify(detail.report.document)).toContain(marker);
    expect(detail.case.status).toBe("draft");
  });

  /**
   * Letters outside Latin never enter the report; the strip says why. The clinic receives the text
   * as typed; fails when a stray keyboard layout gets letters into it, or the refusal is silent.
   */
  test("keeps the report in Latin characters", async ({ page, workspace }) => {
    await workspace.openCase(PATIENT);
    await workspace.typeAtEnd(" Latin");
    await page.keyboard.type("жщЮ");
    await expect(workspace.pane("report")).toContainText(
      "Only English characters can be used in the report.",
    );
    await expect(workspace.editor).not.toContainText("ж");
    await expect(workspace.editor).toContainText("Latin");
  });

  /**
   * A paragraph becomes a section heading from the palette; a selected word becomes bold. The sign
   * checks read the headings; fails when formatting stops changing the document's structure.
   */
  test("formats headings and bold text", async ({ page, workspace, api }) => {
    const row = await workspace.openCase(PATIENT);
    const stamp = Date.now() % 100000;
    const title = `Addendum ${stamp}`;
    // Earlier runs left their words in the case's report: this run's word is its own.
    const emphasis = `emphasis${stamp}`;
    await workspace.typeAtEnd("");
    await page.keyboard.press("Enter");
    await page.keyboard.type(title);
    await workspace.runCommand("Section heading");
    await expect(
      workspace.editor.getByRole("heading", { name: title }),
    ).toBeVisible();
    await workspace.editor.getByRole("heading", { name: title }).click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type(emphasis);
    await page.keyboard.press("Shift+Home");
    await page.keyboard.press("ControlOrMeta+b");
    await expect(
      workspace.editor.locator("strong", { hasText: emphasis }),
    ).toBeVisible();
    await workspace.waitForSaved();
    await expect
      .poll(async () =>
        JSON.stringify((await api.caseDetail(row.id)).report.document),
      )
      .toContain('"bold"');
  });
});
