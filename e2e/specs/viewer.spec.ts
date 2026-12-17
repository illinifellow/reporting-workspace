/**
 * @file The viewer of an open case: it shows the target and offers its priors, steps through slices,
 * shows and hides the level labels (Shift+O), fills itself with one viewport and back, and puts the
 * prior beside the study or takes it away.
 *
 * Chain step: reading the case. The viewer is where the radiologist forms the findings the report
 * states; a study that does not load, or a prior that cannot be put beside it, leaves the report
 * without its basis.
 *
 * Breaks when the viewer stops loading a case's studies, the slice counter stops following the
 * keyboard, the level labels no longer draw or hide, the layout toggle stops changing the
 * viewports, or compare stops showing the prior.
 */
import type { Locator, Page } from "@playwright/test";
import { caseOwnedBy, E2E_CONFIG } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";

/** The case these tests read: a target with two priors. */
const PATIENT = caseOwnedBy("viewer");

interface Detail {
  target: { accession: string };
  priors: { accession: string }[];
}

/**
 * Painted pixels on the level-label layers of every viewport (the canvases the viewer adds over its
 * images for the labels, by their class).
 *
 * @param page - The page.
 * @returns How many pixels the labels cover.
 */
const labelPixels = (page: Page): Promise<number> =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLCanvasElement>(
        'canvas[aria-hidden="true"][class*="labels"]',
      ),
    ]
      .filter((canvas) => canvas.closest("[data-viewportid]"))
      .reduce((sum, canvas) => {
        const context = canvas.getContext("2d");
        if (!context || !canvas.width || !canvas.height) return sum;
        const { data } = context.getImageData(
          0,
          0,
          canvas.width,
          canvas.height,
        );
        let painted = 0;
        for (let index = 3; index < data.length; index += 4)
          if (data[index]) painted += 1;
        return sum + painted;
      }, 0),
  );

/**
 * @param viewer - The viewer pane.
 * @returns The viewports on screen.
 */
const viewports = (viewer: Locator): Locator =>
  viewer.locator("[data-viewportid]:visible");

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
   * Shift+O hides the level labels and shows them again. The labels name the spine levels the
   * findings refer to; fails when they stop drawing or cannot be hidden from an image.
   */
  test("toggles the level labels", async ({ page, workspace }) => {
    await expect
      .poll(() => labelPixels(page), { timeout: E2E_CONFIG.timeouts.viewer })
      .toBeGreaterThan(0);
    await workspace.focusViewer();
    await page.keyboard.press("Shift+KeyO");
    await expect.poll(() => labelPixels(page)).toBe(0);
    await page.keyboard.press("Shift+KeyO");
    await expect.poll(() => labelPixels(page)).toBeGreaterThan(0);
  });

  /**
   * Shift+M fills the viewer with the active viewport and brings the layout back. Fails when the
   * toggle stops changing the viewports or leaves the layout changed.
   */
  test("fills the viewer with one viewport and back", async ({
    page,
    workspace,
  }) => {
    const viewer = workspace.paneBody("viewer");
    await expect.poll(() => viewports(viewer).count()).toBeGreaterThan(0);
    // One viewport leaves nothing to fill: the prior beside the study gives a second one.
    if ((await viewports(viewer).count()) === 1)
      await viewer
        .getByRole("button", { name: "Show the prior beside the study" })
        .click();
    await expect.poll(() => viewports(viewer).count()).toBeGreaterThan(1);
    const before = await viewports(viewer).count();
    await workspace.focusViewer();
    await page.keyboard.press("Shift+KeyM");
    await expect(viewports(viewer)).toHaveCount(1);
    await page.keyboard.press("Shift+KeyM");
    await expect(viewports(viewer)).toHaveCount(before);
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
