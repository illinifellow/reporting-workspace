/**
 * Settings → Shortcuts: one keymap shown three ways — Keyboard, Leader map, List — with the view
 * switch in the header and each view's subtitle under it.
 */
import SegmentTabs from "@/components/segmentTabs";
import { formatUiString, useStrings } from "@/modules/i18n";
import { SHORTCUTS_CONFIG } from "@/modules/shortcuts/config";
import { shortcutsActions } from "@/modules/shortcuts/reducer";
import { selectShortcutsView } from "@/modules/shortcuts/selectors";
import { KeyboardView } from "@/modules/shortcuts/views/keyboard";
import { LeaderMapView } from "@/modules/shortcuts/views/leaderMap";
import { ListView } from "@/modules/shortcuts/views/list";
import { resolveShortcutViewStrings } from "@/modules/shortcuts/views/strings";
import styles from "@/modules/shortcuts/views/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** @returns The Shortcuts section. */
export const ShortcutsSection = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveShortcutViewStrings);
  const view = useAppSelector(selectShortcutsView);
  return (
    <div className={styles.shortcuts}>
      <div className={styles.header}>
        <p className={`${styles.caption} wrap`}>
          {formatUiString(strings.subtitles[view], {
            leader: SHORTCUTS_CONFIG.leader.label,
          })}
        </p>
        <SegmentTabs
          segments={(["keyboard", "leader", "list"] as const).map((key) => ({
            key,
            label: strings.views[key],
            accent: "neutral",
            count: null,
          }))}
          activeKeys={[view]}
          onSelect={(key) =>
            dispatch(shortcutsActions.SET_VIEW(key as typeof view))
          }
          variant={"calm"}
        />
      </div>
      {view === "keyboard" ? (
        <KeyboardView />
      ) : view === "leader" ? (
        <LeaderMapView />
      ) : (
        <ListView />
      )}
    </div>
  );
};

export default ShortcutsSection;
