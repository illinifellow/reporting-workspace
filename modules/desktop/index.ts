/**
 * The web app's side of the desktop shell (`electron/`): the typed bridge its preload exposes as
 * `window.workspaceDesktop`, and the hook that keeps the native menu in step with the commands.
 * In a browser the bridge is absent and everything here does nothing.
 */
import { useEffect, useMemo, useRef } from "react";
import { COMMANDS } from "@/modules/command/catalog";
import { commandActions } from "@/modules/command/reducer";
import { selectCommandContext } from "@/modules/command/selectors";
import { resolveCommandStrings } from "@/modules/command/strings";
import { getDesktopBridge } from "@/modules/desktop/bridge";
import { buildMenuDescriptors } from "@/modules/desktop/menu";
import { useStrings } from "@/modules/i18n";
import { selectKeymap } from "@/modules/shortcuts/selectors";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

export { getDesktopBridge, type DesktopBridge } from "@/modules/desktop/bridge";

/**
 * Keeps the shell's native menu in step with the commands (pushing a list only when it changed) and
 * runs a picked item as `command/INVOKE` with source `menu`. Mounted once by the main window.
 */
export const useDesktopMenu = (): void => {
  const dispatch = useAppDispatch();
  const context = useAppSelector(selectCommandContext);
  const keymap = useAppSelector(selectKeymap);
  const { titles } = useStrings(resolveCommandStrings);
  const descriptors = useMemo(
    () => buildMenuDescriptors(COMMANDS, context, keymap, titles),
    [context, keymap, titles],
  );
  const pushed = useRef<string | null>(null);
  useEffect(() => {
    const bridge = getDesktopBridge();
    const serialized = JSON.stringify(descriptors);
    if (!bridge || serialized === pushed.current) return;
    pushed.current = serialized;
    bridge.setMenuCommands(descriptors);
  }, [descriptors]);
  useEffect(
    () =>
      getDesktopBridge()?.onMenuCommand((id) =>
        dispatch(commandActions.INVOKE({ id, source: "menu" })),
      ),
    [dispatch],
  );
};
