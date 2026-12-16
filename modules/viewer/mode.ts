/**
 * The viewer's OHIF mode: OHIF's basic mode limited to the extensions the workspace bundles.
 *
 * Basic mode lists SR, SEG, RT, PMAP, PDF and video handlers whose extensions the workspace does not
 * ship (spine MR series are plain image stacks); a handler OHIF cannot find breaks the study load.
 * The mode keeps basic mode's lifecycle, tool groups, toolbar and hanging protocol and changes only
 * data: its id and route, the extension list, the SOP class handlers, and the layout's viewports and
 * right panel. The workspace extension (`modules/ohifext`) hangs each study by the reader's
 * settings once it loaded and drives the tools from the workspace's own toolbar.
 */
import {
  basicLayout,
  basicRoute,
  mode as basicMode,
  modeInstance as basicModeInstance,
} from "@ohif/mode-basic";

const DEFAULT_EXTENSION = "@ohif/extension-default";
const CORNERSTONE_EXTENSION = "@ohif/extension-cornerstone";
const STACK_HANDLER = `${DEFAULT_EXTENSION}.sopClassHandlerModule.stack`;

/** Id of the viewer mode. */
export const VIEWER_MODE_ID = "reporting-workspace-mode";

/**
 * Builds the viewer mode.
 *
 * @param modeRoute - Route name of the mode (`config.yaml` `modeRoute`); the in-memory URL opens it.
 * @returns An OHIF mode object (`id`, `modeFactory`, `modeInstance`, `extensionDependencies`,
 *   `customizations`), passed to OHIF's `App` as a default mode.
 */
export const createViewerMode = (modeRoute: string) => {
  const extensions = {
    [DEFAULT_EXTENSION]: "^3.0.0",
    [CORNERSTONE_EXTENSION]: "^3.0.0",
  };
  const layoutInstance = {
    ...basicLayout,
    props: {
      ...basicLayout.props,
      rightPanels: [`${CORNERSTONE_EXTENSION}.panelModule.panelMeasurement`],
      viewports: [
        {
          namespace: `${CORNERSTONE_EXTENSION}.viewportModule.cornerstone`,
          displaySetsToDisplay: [STACK_HANDLER],
        },
      ],
    },
  };
  const modeInstance = {
    ...basicModeInstance,
    id: VIEWER_MODE_ID,
    routeName: modeRoute,
    displayName: "Reporting Workspace",
    hide: false,
    extensions,
    sopClassHandlers: [STACK_HANDLER],
    routes: [{ ...basicRoute, path: modeRoute, layoutInstance }],
  };
  return {
    ...basicMode,
    id: VIEWER_MODE_ID,
    modeInstance,
    extensionDependencies: extensions,
  };
};
