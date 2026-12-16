/**
 * The worklist's short fact for its pane header and strip: "6 unread".
 */
import { formatUiString, useStrings } from "@/modules/i18n";
import {
  selectFetchedAt,
  selectStatusCounts,
} from "@/modules/worklist/selectors";
import { resolveWorklistStrings } from "@/modules/worklist/strings";
import { useAppSelector } from "@/store/hooks";

/**
 * @returns `"6 unread"`, or `null` before the list loads or when nothing is unread.
 */
export const useUnreadFact = (): string | null => {
  const strings = useStrings(resolveWorklistStrings);
  const unread = useAppSelector(selectStatusCounts).unread;
  const fetchedAt = useAppSelector(selectFetchedAt);
  return fetchedAt === null || unread === 0
    ? null
    : formatUiString(strings.unreadFact, { count: unread });
};
