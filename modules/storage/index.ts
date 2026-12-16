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
  type ReadingIntervalRow,
  type ReportDraftRow,
  type SettingRow,
} from "@/modules/storage/db";
