/**
 * @file Breaks beside the chain: the AI helpers fail, or the viewer gets no images.
 *
 * Step of the chain: resilience · steps 3 and 6 with a helper or the images gone.
 * Degraded condition: the conclusion and review routes answer 500 (first test); every image
 * request of the viewer that reaches the network fails (second test).
 * The chain still completes because the helpers and the images sit beside the report, never in
 * front of it: the radiologist types, the text is saved and Sign works without them. Each signed
 * case is reopened at the end so it stays usable for the next run.
 * What breaks this test: a failing helper that blocks typing, saving or Sign; a viewer without
 * images that leaves the report read-only or unsignable.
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
  // The report module logs every failed helper call as an error.
  "report: conclusion failed",
  "report: review failed",
  "dicom-web",
  // The viewer's DICOMweb client and OHIF's study loading log every refused request; the client
  // also logs the refused request's empty response body, a bare `null`.
  "request failed",
  /^null \(/,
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
    context,
    page,
    workspace,
    api,
  }) => {
    // The viewer asks for `/dicom-web/…` (the server rewrites it to its API route), partly through
    // the service worker: a context route catches the page's requests and the worker's alike.
    // Images the worker already keeps from an earlier visit never reach the network; the count
    // proves the requests that did were refused.
    let refused = 0;
    await context.route("**/dicom-web/**", (route) => {
      refused += 1;
      return route.abort("failed");
    });
    const patient = caseOwnedBy("imagesDown");
    await workspace.openCase(patient);
    await expect.poll(() => refused).toBeGreaterThan(0);
    await expect(workspace.editor).toHaveAttribute("contenteditable", "true");
    await editSignAndReopen(page, workspace, api, patient);
  });
});
