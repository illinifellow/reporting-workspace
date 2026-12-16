/**
 * The Stats screen until personal statistics arrive: a full-screen tile with a calm empty state.
 */
import { LuChartColumn } from "react-icons/lu";
import { EmptyState } from "@/components/emptyState";
import { CommandButton } from "@/modules/command/commandButton";
import { useStrings } from "@/modules/i18n";
import { resolveWorkstationStrings } from "@/modules/workstation/strings";
import styles from "@/modules/workstation/components/statsScreen/index.module.scss";

/** @returns The Stats screen. */
export const StatsScreen = () => {
  const strings = useStrings(resolveWorkstationStrings);
  return (
    <section className={styles.stats} data-surface={"stats"}>
      <header className={styles.header}>
        <h1 className={styles.title}>{strings.stats.title}</h1>
        <CommandButton id={"settings.close"} />
      </header>
      <EmptyState
        icon={LuChartColumn}
        title={strings.stats.emptyTitle}
        body={strings.stats.emptyBody}
      />
    </section>
  );
};

export default StatsScreen;
