/**
 * Ambient declarations of the vendored OHIF sources (`modules/viewer/ohif`), resolved by webpack
 * aliases (`build/webpack.js`). OHIF is not type-checked with the app: its sources follow their own
 * compiler settings, so the viewer module sees them as untyped modules and validates at its seams.
 */
declare module "@ohif/app-src/*";
declare module "@ohif/extension-default";
declare module "@ohif/extension-cornerstone";
declare module "@ohif/extension-cornerstone-dicom-seg";
declare module "@ohif/mode-basic";
declare module "@ohif/ui-next";
declare module "@ohif/core";
