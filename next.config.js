/**
 * Next.js configuration of the Reporting Workspace.
 *
 * Pages Router on webpack. What it settles:
 * - agent rule files and upgrade reminders Next 16 writes into a project are switched off, so the
 *   repository holds only what the product runs, builds or tests;
 * - `*.yaml` imports go through `yaml-loader`, so configs and strings are plain YAML files;
 * - the embedded Postgres (PGlite, wasm) and the native argon2 binding load from `node_modules` on the
 *   server instead of being bundled;
 * - `/dicom-web/*` is served by the authenticated API route `/api/dicom-web/*` on the same origin;
 * - `/cases/<id>` is the workspace page with that case open (`modules/case/useCaseRoute`), and the
 *   older `/case/<id>` redirects there permanently with its query; both prefixes come from
 *   `modules/routes/config.yaml`;
 * - every response carries the security headers of `server/http/securityHeaders.js`;
 * - the dev terminal carries the server's request log and browser errors only, so the dev log stays
 *   readable;
 * - the embedded OHIF viewer builds with the app (`modules/viewer/build/webpack.js`).
 *
 * @param {string} phase - Next build phase; the development server needs `eval` for live reload.
 * @returns {import("next").NextConfig} The configuration.
 */
const { readFileSync } = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");
const { PHASE_DEVELOPMENT_SERVER } = require("next/constants");
const { buildSecurityHeaders } = require("./server/http/securityHeaders.js");
const { applyViewerWebpack } = require("./modules/viewer/build/webpack.js");

/** The route declarations the app reads too (`modules/routes`): the case address and its older form. */
const ROUTES = YAML.parse(
  readFileSync(path.join(__dirname, "modules/routes/config.yaml"), "utf8"),
);

module.exports = (phase) => ({
  reactStrictMode: true,
  agentRules: false,
  experimental: { agentUpgrade: false, agentFeedback: false },
  // The dev indicator badge sat over the side bar's avatar; the workstation needs none.
  devIndicators: false,
  // The dev terminal carries the server's own request log and real browser errors only: Next's
  // per-request lines repeated the request log, browser warnings stay in the browser.
  logging: { browserToTerminal: "error", incomingRequests: false },
  serverExternalPackages: [
    "@electric-sql/pglite",
    "@node-rs/argon2",
    "drizzle-kit",
  ],
  outputFileTracingIncludes: {
    "/api/docs/[asset]": ["./node_modules/swagger-ui-dist/**/*"],
    "/api/**/*": ["./server/db/migrations/**/*"],
  },
  async rewrites() {
    return [
      { source: "/dicom-web/:path*", destination: "/api/dicom-web/:path*" },
      { source: `${ROUTES.case}/:case`, destination: "/?case=:case" },
    ];
  },
  async redirects() {
    return [
      {
        source: `${ROUTES.legacyCase}/:case`,
        destination: `${ROUTES.case}/:case`,
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: buildSecurityHeaders({
          allowEval: phase === PHASE_DEVELOPMENT_SERVER,
        }),
      },
    ];
  },
  webpack: (config, { isServer }) => {
    config.resolve.extensions.push(".yaml", ".yml");
    config.module.rules.push({ test: /\.ya?ml$/, use: "yaml-loader" });
    return applyViewerWebpack(config, { isServer });
  },
});
