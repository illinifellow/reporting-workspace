/**
 * @file Breaks away from the chain: the AI conclusion and review routes answer 500, or every
 * image request of the viewer fails. The radiologist still edits the report and signs it.
 *
 * Resilience: each test imposes one degraded condition on the chain's middle (the AI helpers, the
 * images) and requires the report to be edited, saved and signed anyway. Each signed case is
 * reopened at the end so the case stays usable for the next run.
 *
 * Breaks when a failing helper blocks typing, saving or Sign, or when a viewer without images
 * leaves the report read-only or unsignable.
 */
import type { Page } from "@playwright/test";
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";
import type { Workspace } from "@/e2e/support/workspace";
import type { WorkspaceApi } from "@/e2e/support/api";

/** What a failing route or image request may leave in the console and the request log. */
const DEGRADED = [
  "Failed to load resource",
  "ERR_FAILED",
  "report/conclusion",
  "report/review",
  "dicom-web",
];

/**
 * Types into the open report, signs it, expects the hold, then reopens the report.
 *
 * @param page - The page of the test.
 * @param workspace - The workspace page object.
 * @param api - The server API of the test.
 * @param patient - The patient whose case is open.
 */
const editSignAndReopen = async (
  page: Page,
  workspace: Workspace,
  api: WorkspaceApi,
  patient: string,
): Promise<void> => {
  await workspace.typeAtEnd(" Edited while a helper is down.");
  await workspace.waitForSaved();
  await workspace.reportButton("Sign").click();
  await expect
    .poll(async () => (await api.caseOf(patient)).status)
    .toBe("on_hold");
  const { id } = await api.caseOf(patient);
  await page.goto(`/cases/${id}`);
  await workspace.waitForReport();
  await workspace.reportButton(/^Reopen · \d+:\d{2}$/).click();
  await expect(workspace.reportButton("Sign")).toBeVisible();
};

test.describe("degraded chain", () => {
  test.use({ allowErrors: DEGRADED });

  /**
   * With the conclusion and review routes answering 500, Generate conclusion and Review with AI
   * fail, yet typing, saving and Sign still work. The helpers sit beside the chain: the radiologist
   * must be able to finish the report by hand. Fails when a failed helper leaves the editor locked,
   * the save broken or Sign unavailable.
   */
  test("edits and signs while the AI helpers fail", async ({
    page,
    workspace,
    api,
  }) => {
    for (const path of ["conclusion", "review"])
      await page.route(`**/api/cases/*/report/${path}`, (route) =>
        route.fulfill({ status: 500, json: { error: "unavailable" } }),
      );
    const patient = caseOwnedBy("aiDown");
    await workspace.openCase(patient);
    await workspace.reportButton("Generate conclusion").click();
    await workspace.reportButton("Review with AI").click();
    await expect(workspace.editor).toHaveAttribute("contenteditable", "true");
    await editSignAndReopen(page, workspace, api, patient);
  });

  /**
   * With every image request of the viewer failing, the report of the case is still editable and
   * signable. A study that does not load must not hold the written report hostage; fails when the
   * editor stays locked or Sign stays unavailable without images.
   */
  test("edits and signs while the viewer cannot load images", async ({
    page,
    workspace,
    api,
  }) => {
    await page.route("**/api/dicom-web/**", (route) => route.abort("failed"));
    const patient = caseOwnedBy("imagesDown");
    await workspace.openCase(patient);
    await expect(workspace.editor).toHaveAttribute("contenteditable", "true");
    await editSignAndReopen(page, workspace, api, patient);
  });
});
