/**
 * @file The viewer of an open case: it shows the target and offers its priors, steps through slices
 * and puts the prior beside the study or takes it away.
 *
 * Chain step: reading the case. The viewer is where the radiologist forms the findings the report
 * states; a study that does not load, or a prior that cannot be put beside it, leaves the report
 * without its basis.
 *
 * Breaks when the viewer stops loading a case's studies, the slice counter stops following the
 * keyboard, or compare stops showing the prior.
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
    await workspace.focusViewer();
    await expect(workspace.viewerTitle).toContainText(/image 1\//);
    await page.keyboard.press("Shift+KeyJ");
    await expect(workspace.viewerTitle).toContainText(/image 2\//);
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
    const viewer = workspace.paneBody("viewer");
    const compare = viewer.getByRole("button", {
      name: "Show the prior beside the study",
    });
    const priorOnScreen = viewer
      .locator('[data-cy^="viewport-overlay-"]')
      .filter({ hasText: detail.priors[0].accession.slice(0, 7) });
    const wasOn = (await priorOnScreen.count()) > 0;
    await compare.click();
    if (wasOn) await expect(priorOnScreen).toHaveCount(0);
    else await expect(priorOnScreen.first()).toBeVisible();
    await compare.click();
    if (wasOn) await expect(priorOnScreen.first()).toBeVisible();
    else await expect(priorOnScreen).toHaveCount(0);
  });
});
