/**
 * The worklist's counts for the status bar: "24 cases · 6 unread".
 */
import { formatUiString, useStrings } from "@/modules/i18n";
import { resolveStatusStrings } from "@/modules/status/strings";
import {
  selectFetchedAt,
  selectStatusCounts,
} from "@/modules/worklist/selectors";
import { useAppSelector } from "@/store/hooks";

/** @returns The counts, or nothing before the first load. */
export const WorklistCounts = () => {
  const strings = useStrings(resolveStatusStrings);
  const counts = useAppSelector(selectStatusCounts);
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const fetchedAt = useAppSelector(selectFetchedAt);
  if (fetchedAt === null) return null;
  return (
    <span className={"mono"} data-segment={"counts"}>
      {formatUiString(strings.counts, { total, unread: counts.unread })}
    </span>
  );
};

export default WorklistCounts;
