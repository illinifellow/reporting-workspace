/**
 * Public surface of the browser storage module.
 */
export {
  getWorkspaceDatabase,
  isIndexedDbAvailable,
  readSetting,
  writeSetting,
  WorkspaceDatabase,
  type SettingRow,
} from "@/modules/storage/db";
