/**
 * @file Working without a network: an edit and a signature made offline reach the server later.
 *
 * Step of the chain: resilience · steps 3 to 6 without a network.
 * Degraded condition: the browser goes offline in the middle of the chain, after the case is open.
 * The chain still completes because edits and the signature wait in this computer's queue (the
 * Sync popover lists them), survive a reload, and are delivered once the connection returns.
 * What breaks this test: an offline edit or signature lost, a Sync popover that no longer shows the
 * real queue, a workspace that does not open offline, a queue that does not drain when the network
 * is back.
 */
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";

/** Requests and console lines an offline browser produces on purpose. */
test.use({
  allowErrors: [
    "ERR_INTERNET_DISCONNECTED",
    "Failed to fetch",
    "ERR_NETWORK_CHANGED",
    // Frames the service worker had not kept yet cannot load offline; the viewer reports each one.
    "IMAGE_LOAD_FAILED",
    "net::ERR_FAILED",
  ],
});

/**
 * With the browser offline, an edit and Sign wait on this computer (the Sync popover lists
 * the signature), both survive a reload, and once the network returns the case reaches On
 * hold with the offline text and the queue is empty. Degraded condition: no network in the
 * middle of the chain; the chain still completes, the case opened, read, edited and signed.
 *
 * Fails when the offline text or the signature is lost, the reload drops either, the Sync
 * popover stops showing the queue, or the queue does not drain when the network is back.
 */
test("queues an offline edit and signature, then delivers them", async ({
  page,
  context,
  workspace,
  api,
}) => {
  const patient = caseOwnedBy("offline");
  const row = await workspace.openCase(patient);
  // A second visit once the service worker runs: it controls the page and keeps what it loads,
  // the viewer and the first images included.
  await expect
    .poll(() =>
      page.evaluate(() => navigator.serviceWorker.controller !== null),
    )
    .toBe(true);
  await page.reload();
  await workspace.waitForReport();
  await workspace.waitForImages();
  await workspace.typeAtEnd(" Online part.");
  await workspace.waitForSaved();
  const sync = workspace.rail.getByRole("button", { name: "Sync" });
  await sync.click();
  const popover = page.locator('[data-surface="sync"]');
  await expect(popover).toContainText("Everything is saved");
  await page.keyboard.press("Escape");
  await context.setOffline(true);
  const offlineText = `Written offline ${Date.now() % 100000}.`;
  await workspace.typeAtEnd(` ${offlineText}`);
  await expect(workspace.statusBar).toContainText(/offline/i);
  await workspace.reportButton("Sign").click();
  await expect(workspace.pane("report")).toContainText(
    "Signed — waiting for connection",
  );
  await sync.click();
  await expect(popover).toContainText("You're offline.");
  await expect(popover).toContainText("Signature");
  await page.keyboard.press("Escape");
  await page.reload();
  await workspace.waitForReport();
  await expect(workspace.editor).toContainText(offlineText);
  await expect(workspace.pane("report")).toContainText(
    "Signed — waiting for connection",
  );
  await context.setOffline(false);
  await expect
    .poll(async () => (await api.caseOf(patient)).status)
    .toBe("on_hold");
  expect(
    JSON.stringify((await api.caseDetail(row.id)).report.document),
  ).toContain(offlineText);
  await sync.click();
  await expect(popover).toContainText("Everything is saved");
  await page.keyboard.press("Escape");
  // Reopened during the hold, so the next run starts from an editable draft.
  await workspace.reportButton(/^Reopen · \d+:\d{2}$/).click();
  await expect
    .poll(async () => (await api.caseOf(patient)).status)
    .toBe("draft");
});
