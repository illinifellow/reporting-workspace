/**
 * @file Opening and closing a case from the worklist or a shared link, with the patient sheet.
 *
 * Step of the chain: 1 · open the case.
 * What the radiologist does: presses the patient's name on a worklist card (and again to close
 * it), or follows a `/cases/<id>` link a colleague shared, then reads the patient sheet.
 * What must hold: the case opens under its own address with its report; the card and the sheet
 * show the patient's name, age, sex, date of birth, weight, clinical history and studies as the
 * server holds them. Every later step starts here.
 * What breaks this test: a card that stops opening its case, a second press that no longer closes
 * it, an address that disagrees with the open case, a shared link that opens another case or none,
 * a patient sheet that misses a fact the server holds.
 */
import { caseOwnedBy } from "@/e2e/config";
import { expect, test } from "@/e2e/support/fixtures";

/** The case these tests only read; it is never changed. */
const PATIENT = caseOwnedBy("worklist");

/**
 * Pressing the patient's name opens the case under its own address; pressing it again closes it.
 * The first step of every report: fails when a card stops opening its case or the address and the
 * open case disagree.
 */
test("opens and closes a case from its card", async ({
  page,
  workspace,
  api,
}) => {
  const row = await api.caseOf(PATIENT);
  await workspace.open();
  await workspace.openButton(PATIENT).click();
  await expect(page).toHaveURL(new RegExp(`/cases/${row.id}$`));
  await workspace.waitForReport();
  await expect(workspace.statusBar).toContainText(`Opened ${PATIENT}`);
  await workspace.openButton(PATIENT).click();
  // A draft waits for this reader's signature: closing it asks first, and the reader leaves anyway.
  if (row.status === "draft")
    await page
      .getByRole("dialog", { name: "Leave without signing?" })
      .getByRole("button", { name: "Leave without signing" })
      .click();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("region", { name: "Patient details of the open case" }),
  ).toHaveCount(0);
});

/**
 * A `/cases/<id>` link opens that case with its report, and the card unfolds the patient's facts,
 * history and studies as the server holds them. A shared link is how a colleague hands a case
 * over; fails when the link opens another case or none, or the card misses a fact the server holds.
 */
test("opens a shared case link with the patient sheet", async ({
  page,
  workspace,
  api,
}) => {
  const row = await workspace.openCase(PATIENT);
  const detail = (await api.caseDetail(row.id)) as unknown as {
    patient: {
      displayName: string;
      sex: string;
      ageYears: number;
      birthDate: string;
      weightKg: number | null;
    };
    target: { accession: string; studyInstanceUid: string };
  };
  await expect(page).toHaveURL(new RegExp(`/cases/${row.id}$`));
  const sheet = page.getByRole("region", {
    name: "Patient details of the open case",
  });
  await expect(sheet).toBeVisible();
  // The card's top line holds the name, age and sex; the sheet only what the card does not.
  const cardTop = workspace.openButton(PATIENT).locator("xpath=..");
  await expect(workspace.openButton(PATIENT)).toHaveText(
    detail.patient.displayName,
  );
  await expect(cardTop).toContainText(`${detail.patient.ageYears}y`);
  await expect(
    cardTop.locator(`[data-sex="${detail.patient.sex}"]`),
  ).toHaveCount(1);
  await expect(sheet).toContainText("Date of birth");
  await expect(sheet.getByRole("definition").first()).toContainText(
    detail.patient.birthDate.slice(0, 4),
  );
  if (detail.patient.weightKg !== null)
    await expect(sheet).toContainText(`${detail.patient.weightKg} kg`);
  await expect(sheet).toContainText("Clinical history");
  await expect(sheet).toContainText(detail.target.accession);
  // The Study UID is too long to show: the sheet names it and copies it on a press.
  await expect(
    sheet.getByRole("button", {
      name: `Copy Study UID ${detail.target.studyInstanceUid}`,
    }),
  ).toBeVisible();
  const history = sheet.getByRole("button", {
    name: "Show or hide Clinical history",
  });
  await history.click();
  await expect(history).toHaveAttribute("aria-expanded", "false");
  await history.click();
  await expect(history).toHaveAttribute("aria-expanded", "true");
});
