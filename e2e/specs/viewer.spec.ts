/**
 * @file The viewer of an open case: the target, its priors, slice by slice.
 *
 * Step of the chain: 2 · read the images.
 * What the radiologist does: looks at the target study, steps through its slices from the keyboard
 * and puts the latest prior beside it to see what changed.
 * What must hold: the viewports show the target study, the slice counter follows the keys, and
 * compare shows the prior and takes it away. The findings the report states are formed here.
 * What breaks this test: a viewer that loads another study or none, hides that priors exist, a
 * slice counter that stops following the keyboard, a compare that shows no prior or cannot be
 * turned off.
 */
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";

/** The case these tests read: a target with two priors. */
const PATIENT = caseOwnedBy("viewer");

interface Detail {
  target: { accession: string };
  priors: { accession: string }[];
}

/** The tests share the user's compare setting, so they run one after the other. */
test.describe.configure({ mode: "default" });

test.describe("viewer", () => {
  let detail: Detail;

  test.beforeEach(async ({ workspace, api }) => {
    const row = await workspace.openCase(PATIENT);
    detail = (await api.caseDetail(row.id)) as unknown as Detail;
    await workspace.waitForImages();
  });

  /**
   * The viewports show the target study (its accession in their corner text), and a case with
   * priors offers to compare with them. Reading starts here: fails when the viewer loads another
   * study, none, or hides that priors exist.
   */
  test("loads the target and offers its priors", async ({ workspace }) => {
    const viewer = workspace.paneBody("viewer");
    await expect(
      viewer
        .locator('[data-cy^="viewport-overlay-"]')
        .filter({ hasText: detail.target.accession.slice(0, 7) })
        .first(),
    ).toBeVisible();
    await expect(
      viewer.getByRole("button", { name: "Show the prior beside the study" }),
    ).toHaveCount(detail.priors.length ? 1 : 0);
  });

  /**
   * Shift+J and Shift+U move one slice forward and back; the pane title follows. The radiologist
   * reads a series slice by slice; fails when the keys stop moving the slice or the counter lies.
   */
  test("steps through slices from the keyboard", async ({
    page,
    workspace,
  }) => {
    // The grid may be laid again while the study settles, which takes the keyboard from the
    // viewport: the first step is retried from a fresh focus until it lands.
    await expect(async () => {
      await workspace.focusViewer();
      await expect(workspace.viewerTitle).toContainText(/image 1\//);
      await page.keyboard.press("Shift+KeyJ");
      await expect(workspace.viewerTitle).toContainText(/image 2\//, {
        timeout: 3000,
      });
    }).toPass();
    await page.keyboard.press("Shift+KeyJ");
    await expect(workspace.viewerTitle).toContainText(/image 3\//);
    await page.keyboard.press("Shift+KeyU");
    await expect(workspace.viewerTitle).toContainText(/image 2\//);
  });

  /**
   * Compare puts the latest prior beside the study and takes it away again. Change since the prior
   * is part of most reports; fails when compare shows no prior or cannot be turned off.
   */
  test("compares with the prior", async ({ workspace }) => {
    const priorOnScreen = workspace
      .paneBody("viewer")
      .locator('[data-cy^="viewport-overlay-"]')
      .filter({ hasText: detail.priors[0].accession.slice(0, 7) });
    // Compare is the reader's setting: both states are checked and it is put back as it was.
    const wasOn = await workspace.comparing();
    for (const on of [!wasOn, wasOn]) {
      await workspace.setComparing(on);
      if (on) await expect(priorOnScreen.first()).toBeVisible();
      else await expect(priorOnScreen).toHaveCount(0);
    }
  });
});
