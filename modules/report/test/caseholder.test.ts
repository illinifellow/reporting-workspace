/**
 * The record naming the window family that edits a case, kept in the workspace IndexedDB so every
 * window of the browser reads it. Breaks if a family does not see its own record, if a stale record
 * of a crashed window still counts, if a window clears the record of another family, or if writing
 * a record leaves stale records of other cases behind.
 */
import "fake-indexeddb/auto";
import { REPORT_CONFIG } from "@/modules/report/config";
import {
  isHeldByFamily,
  recordFamilyHolder,
} from "@/modules/report/sagas/tasklock";
import {
  getWorkspaceDatabase,
  readLocalRow,
  writeLocalValue,
} from "@/modules/storage";
import { windowFamilyToken } from "@/modules/winsync/family";

const key = (caseId: string) =>
  `${REPORT_CONFIG.caseLock.namePrefix}.holder:${caseId}`;

describe("case holder record", () => {
  it("is seen by the family that wrote it and cleared when it lets go", async () => {
    await recordFamilyHolder("case-a", true);
    expect(await isHeldByFamily("case-a")).toBe(true);
    await recordFamilyHolder("case-a", false);
    expect(await isHeldByFamily("case-a")).toBe(false);
  });

  it("leaves the record of another family when letting go", async () => {
    await writeLocalValue(key("case-b"), "another-family");
    await recordFamilyHolder("case-b", false);
    expect((await readLocalRow(key("case-b")))?.value).toBe("another-family");
    expect(await isHeldByFamily("case-b")).toBe(false);
  });

  it("ignores a record older than the keep time and prunes stale records on the next write", async () => {
    const database = await getWorkspaceDatabase();
    const stale = Date.now() - REPORT_CONFIG.caseLock.holderKeepMs - 1000;
    await database.local.put({
      key: key("case-c"),
      value: windowFamilyToken(),
      updatedAt: stale,
    });
    expect(await isHeldByFamily("case-c")).toBe(false);
    await recordFamilyHolder("case-d", true);
    expect(await readLocalRow(key("case-c"))).toBeUndefined();
    expect(await isHeldByFamily("case-d")).toBe(true);
  });
});
