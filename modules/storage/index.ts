/**
 * Public surface of the browser storage module.
 */
export {
  getWorkspaceDatabase,
  isIndexedDbAvailable,
  readSetting,
  writeSetting,
  WorkspaceDatabase,
  type KeyImageOutboxRow,
  type ReportDraftRow,
  type SettingRow,
} from "@/modules/storage/db";
