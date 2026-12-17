/**
 * The frame of a pane window: the pane's name and "Return to the workspace" on top, the pane's
 * body below, on the base layer with the bezel on every side (no side bar in a pane window). A
 * pane the reader set apart (`display.paneThemes`) shows its tile in its own theme.
 */
import { useEffect, type ReactNode } from "react";
import { LuSquareArrowDownLeft } from "react-icons/lu";
import Button from "@/components/button";
import { HoverHintProvider } from "@/components/hoverHint";
import { useStrings } from "@/modules/i18n";
import { paneThemeOf, selectPaneThemes } from "@/modules/settings/paneTheme";
import { settingsActions } from "@/modules/settings/reducer";
import { shortcutsActions } from "@/modules/shortcuts/reducer";
import { userActions } from "@/modules/user/reducer";
import { winsyncActions } from "@/modules/winsync/reducer";
import { returnFromPaneWindow } from "@/modules/winsync/sagas";
import { WORKSTATION_CONFIG } from "@/modules/workstation/config";
import { paneFamily, type PaneId } from "@/modules/workstation/panes";
import { resolveWorkstationStrings } from "@/modules/workstation/strings";
import styles from "@/modules/winsync/paneWindow.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import Scroller from "@/components/scroller";
import { Notices } from "@/modules/notices";

/**
 * @param props.pane - The pane this window shows.
 * @param props.children - The pane's body.
 * @returns The pane window.
 */
export const PaneWindow = ({
  pane,
  children,
}: {
  pane: PaneId;
  children: ReactNode;
}) => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveWorkstationStrings);
  const theme = paneThemeOf(useAppSelector(selectPaneThemes), paneFamily(pane));
  useEffect(() => {
    dispatch(userActions.GET_ME());
    dispatch(settingsActions.READ_PREFERENCES());
    dispatch(shortcutsActions.READ_OVERRIDES());
    dispatch(winsyncActions.START({ kind: "pane", pane }));
  }, [dispatch, pane]);
  useEffect(() => {
    document.title = strings.panes[paneFamily(pane)];
  }, [pane, strings]);
  return (
    <HoverHintProvider>
      <div className={styles.window}>
        <section
          className={styles.tile}
          data-surface={`pane.${pane}`}
          data-theme={theme}
          data-variant={
            WORKSTATION_CONFIG.panes.find(
              (entry) => entry.id === paneFamily(pane),
            )?.variant
          }
        >
          <header className={styles.header}>
            <h1 className={`${styles.title} truncate`}>
              {strings.panes[paneFamily(pane)]}
            </h1>
            <Button
              variant={"ghost"}
              size={"small"}
              Icon={LuSquareArrowDownLeft}
              onClick={() => returnFromPaneWindow(pane)}
            >
              {strings.window.returnPane}
            </Button>
          </header>
          <Scroller className={styles.body} axes={"both"} casts>
            {children}
          </Scroller>
        </section>
      </div>
      <Notices />
    </HoverHintProvider>
  );
};

export default PaneWindow;
