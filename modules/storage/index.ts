/**
 * Public surface of the browser storage module.
 */
export {
  deleteSettings,
  getWorkspaceDatabase,
  isIndexedDbAvailable,
  readSetting,
  writeSetting,
  WorkspaceDatabase,
  READING_INTERVALS_LANE,
  READING_INTERVALS_PATH,
  type KeyImageOutboxRow,
  type OutboxRow,
  type OutboxRowError,
  type OutboxRowState,
  type ReportDraftRow,
  type SettingRow,
} from "@/modules/storage/db";
