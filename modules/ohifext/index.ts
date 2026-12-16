/**
 * The workspace's OHIF extension: everything the platform changes in OHIF goes through it (styles in
 * both themes, toolbar, hanging protocols, commands, the level overlay, the Redux wiring). OHIF's
 * sources stay as embedded; the viewer module (`modules/viewer`) registers this object at startup and
 * OHIF obeys it.
 *
 * For now it is a stub with its id and no modules, so the registration path exists before the
 * extension's content lands.
 */

/** Extension id, the prefix of every module it registers (`<id>.<moduleType>.<name>`). */
export const OHIFEXT_ID = "reporting-workspace";

/** The extension object OHIF's `ExtensionManager` registers. */
export const ohifExtension = {
  id: OHIFEXT_ID,
};
