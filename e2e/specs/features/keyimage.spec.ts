/**
 * @file Key images in the report: added from the viewer, moved, removed, kept after a reload.
 *
 * Feature (beside the chain): the key images of step 4 beyond adding one.
 * What the radiologist does: adds two key images, moves the second one up with Alt+↑ from its
 * caption, removes one with its remove button, reloads the case.
 * What must hold: each add puts an image block in the report; the move changes the images' place
 * in the document; the remove takes exactly that image out; the server's latest version holds the
 * result, and the report shows it again after a reload. The order of key images is the order the
 * clinic reads them in.
 * What breaks this test: an add without an image block, Alt+↑ that moves nothing, a remove that
 * takes the wrong image or none, a state that is lost on reload or never saved.
 */
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";

/** A report document node, as far as this test reads it. */
interface DocNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
}

/**
 * @param document - The report document.
 * @returns The top-level index of each key image, by id, in document order.
 */
const keyImagesOf = (document: unknown): { id: string; index: number }[] =>
  ((document as DocNode).content ?? []).flatMap((node, index) =>
    node.type === "keyImage" ? [{ id: String(node.attrs?.id), index }] : [],
  );

/**
 * Two adds, a move up by Alt+↑, a remove by the image's button: the server holds each state and a
 * reload shows the same images. The images this test added are removed at the end. Fails when an
 * add, the move or the remove does not reach the document, or a reload shows another state.
 */
test("adds, moves and removes key images, and keeps them after a reload", async ({
  page,
  workspace,
  api,
}) => {
  const row = await workspace.openCase(caseOwnedBy("featureKeyImage"));
  await workspace.waitForImages();
  const serverImages = async () =>
    keyImagesOf((await api.caseDetail(row.id)).report.document);
  const before = await serverImages();
  const viewport = workspace
    .paneBody("viewer")
    .locator("[data-viewportid]")
    .first();
  const addKeyImage = async (expected: number) => {
    await viewport.hover();
    await viewport.getByRole("button", { name: "Add key image" }).click();
    await expect.poll(async () => (await serverImages()).length).toBe(expected);
  };

  let added: { id: string; index: number }[] = [];
  await test.step("adds two key images", async () => {
    await addKeyImage(before.length + 1);
    await addKeyImage(before.length + 2);
    const known = new Set(before.map((image) => image.id));
    added = (await serverImages()).filter((image) => !known.has(image.id));
    expect(added).toHaveLength(2);
  });

  await test.step("moves the lower image up with Alt+↑", async () => {
    const lower = added[added.length - 1];
    const figure = workspace.editor.locator(`[data-key-image="${lower.id}"]`);
    await figure.locator("figcaption").first().click();
    await page.keyboard.press("Alt+ArrowUp");
    await expect
      .poll(
        async () =>
          (await serverImages()).find((image) => image.id === lower.id)?.index,
      )
      .toBe(lower.index - 1);
  });

  const order = await serverImages();
  await test.step("the reload shows the saved images in their order", async () => {
    await workspace.waitForSaved();
    await page.reload();
    await workspace.ensureCasePanes();
    await workspace.waitForReport();
    await expect(workspace.editor.locator("[data-key-image]")).toHaveCount(
      order.length,
    );
    const shown = await workspace.editor
      .locator("[data-key-image]")
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute("data-key-image")),
      );
    expect(shown).toEqual(order.map((image) => image.id));
  });

  await test.step("removes each added image with its button", async () => {
    for (const [index, image] of added.entries()) {
      const figure = workspace.editor.locator(`[data-key-image="${image.id}"]`);
      await figure.hover();
      await figure.getByRole("button", { name: "Remove the image" }).click();
      await expect(figure).toHaveCount(0);
      await expect
        .poll(async () => (await serverImages()).length)
        .toBe(before.length + added.length - index - 1);
    }
    expect((await serverImages()).map((image) => image.id)).toEqual(
      before.map((image) => image.id),
    );
  });

  await test.step("the reload shows the images as they were before", async () => {
    await workspace.waitForSaved();
    await page.reload();
    await workspace.ensureCasePanes();
    await workspace.waitForReport();
    await expect(workspace.editor.locator("[data-key-image]")).toHaveCount(
      before.length,
    );
  });
});
