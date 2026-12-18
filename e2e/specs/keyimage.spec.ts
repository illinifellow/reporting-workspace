/**
 * @file Key images: the "Add key image" button inside the viewport (bottom centre of the image)
 * puts the slice on screen into the report as an image block, and the block survives the save.
 *
 * Chain step: preparing the report. A key image is the picture the finding refers to; one that
 * appears on screen but is not saved is missing from the report the clinic receives.
 *
 * Breaks when the button disappears from the viewport, a press adds no image block to the report,
 * or the block never reaches the version the server keeps.
 */
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";

/**
 * Pressing Add key image in the first viewport adds a key image block to the report and the
 * server's latest version holds it. The radiologist signs what the server keeps; fails when the
 * button is missing from the viewport, the press adds nothing, or the block is not saved.
 */
test("adds a key image from the viewport to the report", async ({
  workspace,
  api,
}) => {
  const row = await workspace.openCase(caseOwnedBy("keyImage"));
  await workspace.waitForImages();
  const before = JSON.stringify((await api.caseDetail(row.id)).report.document);
  const viewport = workspace
    .paneBody("viewer")
    .locator("[data-viewportid]")
    .first();
  await viewport.hover();
  await viewport.getByRole("button", { name: "Add key image" }).click();
  await workspace.waitForSaved();
  await expect
    .poll(async () =>
      JSON.stringify((await api.caseDetail(row.id)).report.document),
    )
    .not.toBe(before);
  await expect
    .poll(async () =>
      JSON.stringify((await api.caseDetail(row.id)).report.document),
    )
    .toContain('"keyImage"');
});
