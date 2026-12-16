/**
 * The workload in chips, one per status with its count — the same grouping as the worklist's
 * tabs. Shown on the welcome screen; a skeleton holds its place while the list loads.
 */
import { Skeleton } from "@/components/skeleton";
import { useStrings } from "@/modules/i18n";
import { CASE_STATUSES } from "@/modules/worklist/config";
import { StatusChip } from "@/modules/worklist/components/statusChip";
import {
  selectFetchedAt,
  selectStatusCounts,
} from "@/modules/worklist/selectors";
import { resolveWorklistStrings } from "@/modules/worklist/strings";
import styles from "@/modules/worklist/components/workload/index.module.scss";
import { useAppSelector } from "@/store/hooks";

/** @returns The workload chips. */
export const WorkloadChips = () => {
  const strings = useStrings(resolveWorklistStrings);
  const counts = useAppSelector(selectStatusCounts);
  const fetchedAt = useAppSelector(selectFetchedAt);
  if (fetchedAt === null)
    return (
      <span className={styles.workload} aria-hidden={"true"}>
        {CASE_STATUSES.map((status) => (
          <Skeleton key={status} shape={"chip"} />
        ))}
      </span>
    );
  return (
    <span className={styles.workload} aria-label={strings.workload}>
      {CASE_STATUSES.map((status) => (
        <span key={status} className={styles.item}>
          <StatusChip status={status} now={0} />
          <span className={`${styles.count} mono`}>{counts[status]}</span>
        </span>
      ))}
    </span>
  );
};

export default WorkloadChips;
