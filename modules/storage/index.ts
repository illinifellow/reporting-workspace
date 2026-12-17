/**
 * Public surface of the browser storage module.
 */
export {
  claimLocalKey,
  deleteLocalValue,
  deleteSettings,
  pruneLocalRows,
  readLocalRow,
  writeLocalValue,
  getWorkspaceDatabase,
  isIndexedDbAvailable,
  readSetting,
  writeSetting,
  WorkspaceDatabase,
  READING_INTERVALS_LANE,
  READING_INTERVALS_PATH,
  type KeyImageOutboxRow,
  type LocalRow,
  type OutboxRow,
  type OutboxRowError,
  type OutboxRowState,
  type ReportDraftRow,
  type SettingRow,
} from "@/modules/storage/db";
export { migrateLegacyLocalStorage } from "@/modules/storage/legacy";
