/**
 * Security headers sent with every response of the workspace (pages, API, DICOMweb).
 *
 * Plain CommonJS because `next.config.js` reads it before any TypeScript is compiled; the API route
 * layer applies the same list to its own responses.
 *
 * The Content-Security-Policy allows only the same origin, plus what the embedded viewer needs:
 * WebAssembly compilation (`wasm-unsafe-eval`) for image codecs, workers and `blob:` URLs for decoded
 * frames and captured key images. Cross-origin isolation (COOP + COEP) lets the viewer use
 * `SharedArrayBuffer`.
 */

/**
 * Builds the header list.
 *
 * @param {{ allowEval?: boolean }} [options] - `allowEval: true` adds `'unsafe-eval'` to `script-src`,
 *   which the development server's live reload needs; omitted or false in every built deployment.
 * @returns {{ key: string, value: string }[]} Header name/value pairs.
 */
const buildSecurityHeaders = ({ allowEval = false } = {}) => {
  const scriptSources = ["'self'", "'wasm-unsafe-eval'"];
  if (allowEval) scriptSources.push("'unsafe-eval'");
  const contentSecurityPolicy = [
    "default-src 'self'",
    `script-src ${scriptSources.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
    { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-Frame-Options", value: "DENY" },
  ];
};

module.exports = { buildSecurityHeaders };
