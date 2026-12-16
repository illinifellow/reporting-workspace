/**
 * Types of the CommonJS security-header builder shared by `next.config.js` and the API route layer.
 */
export interface SecurityHeader {
  /** Header name. */
  key: string;
  /** Header value. */
  value: string;
}

/**
 * Builds the security header list sent with every response.
 *
 * @param options - `allowEval` adds `'unsafe-eval'` to `script-src` for the development server.
 * @returns Header name/value pairs.
 */
export declare const buildSecurityHeaders: (options?: {
  allowEval?: boolean;
}) => SecurityHeader[];
