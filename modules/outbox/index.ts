/**
 * Public surface of the outbound journal: append a write, read what waits, register the worker.
 */
export { isConfirmDiscardKind } from "@/modules/outbox/config";
export {
  appendWrite,
  discardRows,
  listRows,
  type OutboxItem,
  type OutboxWrite,
} from "@/modules/outbox/journal";
export {
  outboxActions,
  type OutboxConnection,
  type OutboxFailure,
} from "@/modules/outbox/reducer";
export {
  selectOutboxConnection,
  selectOutboxCounts,
  selectOutboxItems,
  selectOutboxItemsOfCase,
  selectOutboxLastSentAt,
} from "@/modules/outbox/selectors";
export { registerServiceWorker } from "@/modules/outbox/serviceWorker";
export { waitForWriteSaga, type WriteFate } from "@/modules/outbox/sagas/wait";
