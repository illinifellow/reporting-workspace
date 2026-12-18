/**
 * @file Key images: the slice on screen goes into the report from its viewport.
 *
 * Step of the chain: 4 · add key images.
 * What the radiologist does: presses "Add key image" at the bottom centre of a viewport.
 * What must hold: the report gets an image block of that slice and the server's latest version
 * holds it. A key image is the picture a finding refers to; one shown but not saved is missing
 * from the report the clinic receives.
 * What breaks this test: the button gone from the viewport, a press that adds no image block, a
 * block that never reaches the version the server keeps.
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
