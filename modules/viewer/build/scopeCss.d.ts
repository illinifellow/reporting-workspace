/** Types of `scopeCss.js` (plain CommonJS, loaded by webpack and by tests). */
import type { Plugin } from "postcss";

export declare const scopeSelector: (
  selector: string,
  scopeClass: string,
) => string;
export declare const createScopePlugin: ((options: {
  scopeClass: string;
}) => Plugin) & {
  postcss: true;
};
