/** Types of `remToPx.js` (plain CommonJS, loaded by webpack and by tests). */
import type { Plugin } from "postcss";

export declare const remToPx: (value: string, rootPx: number) => string;
export declare const createRemToPxPlugin: ((options: {
  rootPx: number;
}) => Plugin) & {
  postcss: true;
};
