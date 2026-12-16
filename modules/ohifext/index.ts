/**
 * The workspace's OHIF extension: everything the platform changes in OHIF goes through it (the
 * look in both themes, the toolbar's commands, the hanging plan, the level overlay, key image
 * capture, the Redux wiring). OHIF's sources stay as embedded; the viewer module
 * (`modules/viewer`) registers this object at startup and OHIF obeys it.
 *
 * When OHIF enters its mode in a viewer instance, the extension wraps the instance in a handle
 * (`adapter.ts`) and lists it in the instance registry (`instances.ts`), where the `viewer` sagas
 * pick it up; on mode exit (the viewer unmounts) it releases the handle. This file and the modules
 * it imports are the OHIF side: only the viewer module imports it, inside the viewer's lazily
 * loaded code.
 */
import {
  createInstanceHandle,
  type OhifManagers,
} from "@/modules/ohifext/adapter";
import { registerInstance } from "@/modules/ohifext/instances";

/** Extension id, the prefix of every module it registers (`<id>.<moduleType>.<name>`). */
export const OHIFEXT_ID = "reporting-workspace";

/** Title of the per-viewport drag handle (OHIF side; the platform's copy never reaches here). */
const DRAG_HANDLE_TITLE = "Drag this image into the report";

/** Releases of the running instances, by OHIF services manager. */
const releases = new WeakMap<object, () => void>();

/** The extension object OHIF's `ExtensionManager` registers. */
export const ohifExtension = {
  id: OHIFEXT_ID,
  /**
   * Wraps the instance and lists it (OHIF calls this when its mode enters).
   *
   * @param managers - The instance's managers.
   */
  onModeEnter: (managers: OhifManagers) => {
    releases.get(managers.servicesManager)?.();
    const { handle, release } = createInstanceHandle(
      managers,
      DRAG_HANDLE_TITLE,
    );
    const unregister = registerInstance(handle);
    releases.set(managers.servicesManager, () => {
      unregister();
      release();
      releases.delete(managers.servicesManager);
    });
  },
  /**
   * Releases the instance (OHIF calls this when its mode exits).
   *
   * @param managers - The instance's managers.
   */
  onModeExit: (managers: Pick<OhifManagers, "servicesManager">) => {
    releases.get(managers.servicesManager)?.();
  },
};
