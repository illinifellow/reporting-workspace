/**
 * @file eslint.config — the linter's whole configuration, in ESLint's flat format.
 *
 * `next/core-web-vitals` plus the project's two structural rules: project imports go through the
 * `@/` alias (a parent-relative chain hides where a file lives), and `components/` never depends on a
 * feature module or the store (a component that does is a module). Tests are unlinted: their
 * correctness is the suite passing and `tsc`.
 */
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import { defineConfig, globalIgnores } from "eslint/config";

/** The parent-relative import ban shared by every block. */
const PARENT_RELATIVE_PATTERN = {
  group: ["..", "../**"],
  message: "Use the @/ alias instead of a parent-relative import.",
};

export default defineConfig([
  globalIgnores([
    "**/node_modules/",
    "**/.next/",
    "**/coverage/",
    "next-env.d.ts",
    "server/db/migrations/",
    "modules/viewer/ohif/",
    "**/test/**",
    "**/*.test.ts",
    "**/*.test.tsx",
  ]),
  {
    extends: [...nextCoreWebVitals],
    rules: {
      "react/display-name": "off",
      "import/no-anonymous-default-export": "off",
      "no-restricted-imports": [
        "error",
        { patterns: [PARENT_RELATIVE_PATTERN] },
      ],
    },
  },
  {
    files: ["components/**/*.ts", "components/**/*.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            PARENT_RELATIVE_PATTERN,
            {
              group: ["@/store", "@/store/**", "@/modules/**", "@/server/**"],
              message:
                "A component may not depend on a feature module, the store or the server. Take what it needs as a prop.",
            },
          ],
        },
      ],
    },
  },
]);
