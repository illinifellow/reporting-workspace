/**
 * @file The dock: closing a pane and showing it again from the side bar gives back the same sizes,
 * collapsing a pane to a strip and expanding it restores its width, and a pane opened in its own
 * window can be returned to the workspace.
 *
 * Around the chain, exclusive: the layout is the reader's, kept for the user across browsers.
 *
 * Breaks when a round trip loses a pane's size, a collapsed pane stays narrow, or a popped-out pane
 * cannot be brought back.
 */
import type { Locator } from "@playwright/test";
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";

/** The case these tests show; they only read it. */
const PATIENT = caseOwnedBy("worklist");

/**
 * @param pane - A pane frame.
 * @returns Its rounded width and height.
 */
const sizeOf = async (
  pane: Locator,
): Promise<{ width: number; height: number }> => {
  const box = await pane.boundingBox();
  if (!box) throw new Error("The pane is not on screen");
  return { width: Math.round(box.width), height: Math.round(box.height) };
};

/**
 * A pane's size once it holds still: the dock animates a layout change, so a size read mid-motion
 * is neither the old size nor the new one.
 *
 * @param pane - A pane frame.
 * @returns Its size after two equal reads a quarter second apart.
 */
const settledSizeOf = async (
  pane: Locator,
): Promise<{ width: number; height: number }> => {
  let previous = await sizeOf(pane);
  await expect
    .poll(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      const current = await sizeOf(pane);
      const still =
        current.width === previous.width && current.height === previous.height;
      previous = current;
      return still;
    })
    .toBe(true);
  return previous;
};

test.describe("dock", () => {
  test.beforeEach(async ({ workspace }) => {
    await workspace.open();
    await workspace.resetLayout();
    await workspace.openCase(PATIENT);
  });

  /**
   * Closing the viewer and showing it again from the side bar puts the viewer and the report
   * back at their sizes. A radiologist who hides a pane for a moment expects the layout they
   * set up, not a new one.
   *
   * Fails when the round trip changes either pane's width or height.
   */
  test("closes and shows a pane at the same size", async ({ workspace }) => {
    const viewer = workspace.pane("viewer");
    const report = workspace.pane("report");
    const before = {
      viewer: await settledSizeOf(viewer),
      report: await settledSizeOf(report),
    };
    await viewer.getByRole("button", { name: "Close", exact: true }).click();
    await expect(viewer).toBeHidden();
    await workspace.rail
      .getByRole("button", { name: "Viewer", exact: true })
      .click();
    await expect(viewer).toBeVisible();
    await expect.poll(() => sizeOf(viewer)).toEqual(before.viewer);
    await expect.poll(() => sizeOf(report)).toEqual(before.report);
  });

  /**
   * Collapse folds the report to a strip under a third of its width, and Expand brings back
   * the size it had. The strip frees room for the images without losing the report's place.
   *
   * Fails when the pane does not narrow or comes back at another size.
   */
  test("collapses a pane to a strip and expands it", async ({
    page,
    workspace,
  }) => {
    const report = workspace.pane("report");
    const before = await settledSizeOf(report);
    await report.getByRole("button", { name: "Collapse", exact: true }).click();
    await expect
      .poll(async () => (await sizeOf(report)).width)
      .toBeLessThan(before.width / 3);
    await page
      .getByRole("button", { name: "Expand", exact: true })
      .first()
      .click();
    await expect.poll(() => sizeOf(report)).toEqual(before);
  });

  /**
   * The report opens in its own window and leaves the dock; Return from that window puts it
   * back in the workspace and closes the window. A radiologist with a second screen moves the
   * report there and back without losing it.
   *
   * Fails when the window does not open with the report, the pane stays in the dock too, or
   * Return leaves the window open or the report missing.
   */
  test("pops a pane out and returns it", async ({ context, workspace }) => {
    const report = workspace.pane("report");
    const [window] = await Promise.all([
      context.waitForEvent("page"),
      report
        .getByRole("button", {
          name: "Open the focused pane in its own window",
        })
        .click(),
    ]);
    await expect(
      window.getByRole("textbox", { name: "Report text" }),
    ).toBeVisible();
    await expect(workspace.pane("report")).toBeHidden();
    await window
      .getByRole("button", { name: /^Return/ })
      .first()
      .click();
    await expect(workspace.editor).toBeVisible();
    await expect.poll(() => window.isClosed()).toBe(true);
  });
});
