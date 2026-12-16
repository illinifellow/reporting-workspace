/**
 * @file The browser side of window placement: this window's own box and the computer's screens
 * through the Window Management API (`getScreenDetails`, permission `window-management`).
 *
 * Without the permission the browser keeps a new window on the screen of the window that opened
 * it; with it, a pane window opens back on the screen it was on. The permission is asked when the
 * reader pops a pane out (a gesture of theirs), never on load.
 */
import type { ScreenArea, WindowBounds } from "@/modules/winsync/placement";

/** What the browser says about the permission: as the Permissions API names it, or unsupported. */
export type ScreensPermission = PermissionState | "unsupported";

/** The part of the Window Management API this module reads. */
interface ScreenDetailsLike {
  screens: readonly ScreenArea[];
}

/** `window` with the Window Management API, which the DOM typings do not carry yet. */
type WindowWithScreens = Window & {
  getScreenDetails?: () => Promise<ScreenDetailsLike>;
};

/**
 * This window's outer box.
 *
 * @returns Its screen position and outer size.
 */
export const readOwnBounds = (): WindowBounds => ({
  left: window.screenX,
  top: window.screenY,
  width: window.outerWidth,
  height: window.outerHeight,
});

/**
 * The permission state of `window-management`.
 *
 * @returns The state; `unsupported` where the API or the permission name is unknown.
 */
export const readScreensPermission = async (): Promise<ScreensPermission> => {
  if (!(window as WindowWithScreens).getScreenDetails || !navigator.permissions)
    return "unsupported";
  try {
    const status = await navigator.permissions.query({
      name: "window-management" as PermissionName,
    });
    return status.state;
  } catch {
    // A browser that has the call but not the permission name throws a TypeError: no support.
    return "unsupported";
  }
};

/**
 * The screens of this computer; asks for the permission when it was not decided yet.
 *
 * @returns The screens' usable areas.
 * @throws When the API is missing or the reader refuses.
 */
export const readScreens = async (): Promise<ScreenArea[]> => {
  const getScreenDetails = (window as WindowWithScreens).getScreenDetails;
  if (!getScreenDetails) throw new Error("Window Management API unavailable");
  const details = await getScreenDetails.call(window);
  return details.screens.map(
    ({ availLeft, availTop, availWidth, availHeight }) => ({
      availLeft,
      availTop,
      availWidth,
      availHeight,
    }),
  );
};
