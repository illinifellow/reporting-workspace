/**
 * @jest-environment node
 */
/**
 * Browser storage: settings persist across opens, and a raised epoch wipes them once. Breaks if a
 * setting is lost between page loads or an origin-wide reset fails to clear old data.
 */
import "fake-indexeddb/auto";
import {
  getWorkspaceDatabase,
  readSetting,
  writeSetting,
} from "@/modules/storage";
import { WorkspaceDatabase } from "@/modules/storage/db";

describe("workspace IndexedDB", () => {
  it("keeps a setting across database opens", async () => {
    const first = await getWorkspaceDatabase("test-keep");
    await writeSetting("theme", "milk", first);
    first.close();
    const second = await getWorkspaceDatabase("test-keep");
    expect(await readSetting("theme", second)).toBe("milk");
  });

  it("wipes settings when the stored epoch is older than the configured one", async () => {
    const stale = new WorkspaceDatabase("test-epoch");
    await stale.open();
    await stale.settings.put({ key: "theme", value: "milk", updatedAt: 1 });
    await stale.meta.put({ id: "epoch", value: 0 });
    stale.close();
    const reopened = await getWorkspaceDatabase("test-epoch");
    expect(await readSetting("theme", reopened)).toBeUndefined();
  });
});
