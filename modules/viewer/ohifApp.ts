/**
 * `@ohif/app` as embedded OHIF code imports it: the app-level utilities OHIF's extensions use.
 *
 * OHIF's own `@ohif/app` entry (`platform/app/src/index.js`) boots a standalone viewer into
 * `#root` as a side effect of being imported, so webpack resolves `@ohif/app` here instead
 * (`build/webpack.js`); this file re-exports the same utilities without booting anything.
 */
export { history } from "@ohif/app-src/utils/history";
export {
  preserveQueryParameters,
  preserveQueryStrings,
} from "@ohif/app-src/utils/preserveQueryParameters";
