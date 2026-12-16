/**
 * The workspace's OHIF extension: everything the platform changes in OHIF goes through it (the
 * look in both themes, the toolbar's commands, the hanging plan, key image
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
import { LabelButton } from "@/modules/ohifext/components/labelbutton";
import { ToolbarFold } from "@/modules/ohifext/components/toolbarfold";
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";

/** Extension id, the prefix of every module it registers (`<id>.<moduleType>.<name>`). */
export const OHIFEXT_ID = "reporting-workspace";

/** Releases of the running instances, by OHIF services manager. */
const releases = new WeakMap<object, () => void>();

/** The extension object OHIF's `ExtensionManager` registers. */
export const ohifExtension = {
  id: OHIFEXT_ID,
  /**
   * The toolbar's button kinds: the glyph-and-words button "Add key image" uses, and the fold
   * that lists the buttons a narrow toolbar has no room for.
   */
  getToolbarModule: () => [
    {
      name: OHIFEXT_CONFIG.keyImageButton.uiType,
      defaultComponent: LabelButton,
    },
    {
      name: OHIFEXT_CONFIG.toolbarFold.uiType,
      defaultComponent: ToolbarFold,
    },
  ],
  /**
   * Wraps the instance and lists it (OHIF calls this when its mode enters).
   *
   * @param managers - The instance's managers.
   */
  onModeEnter: (managers: OhifManagers) => {
    releases.get(managers.servicesManager)?.();
    const { handle, release } = createInstanceHandle(managers);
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
