/**
 * @file Opening and closing a case: the card's name toggles the case and the address follows
 * (`/cases/<id>` while open, the workspace when closed), a `/cases/<id>` link opens that case
 * directly, and the open card unfolds the patient's details, clinical history and studies.
 *
 * Chain step: opening the task. Every later step starts here: a radiologist who cannot open a case
 * from its card or a shared link cannot read or report it at all.
 *
 * Breaks when a card stops opening its case, a second press no longer closes it, the address and
 * the open case disagree, a shared link opens another case or none, or the patient sheet misses a
 * fact the server holds.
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
  await expect(sheet).toContainText(detail.target.studyInstanceUid);
  const history = sheet.getByRole("button", {
    name: "Show or hide Clinical history",
  });
  await history.click();
  await expect(history).toHaveAttribute("aria-expanded", "false");
  await history.click();
  await expect(history).toHaveAttribute("aria-expanded", "true");
});
