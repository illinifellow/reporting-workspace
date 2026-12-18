/**
 * @file The suite's `test` and `expect`: Playwright's, plus the fixtures every spec uses.
 *
 * - `guard` (automatic): records every console error, page error and failed request of every page
 *   of the test's browser contexts. At the end of the test anything not allowed (`allowedConsole` /
 *   `allowedRequests` in `e2e.yaml`, the test's `allowErrors` option, or `guard.allow` during the
 *   test) fails it; everything recorded is attached to the report for `summary.md`.
 *   It also aborts every request naming a case under `protectedCases` in `e2e.yaml`; what those aborts
 *   leave in the console and the request log is expected.
 * - `models` (automatic): deterministic stand-ins of the routes backed by a language model, on the
 *   test's context and every context `openBrowser` opens (`support/models.ts`).
 * - `api`: the workspace's HTTP API with the page's session (cookies shared with the browser).
 * - `workspace`: the page object of the workstation (worklist, viewer, report, dock, side bar).
 * - `openBrowser`: another signed-in browser context (another computer), closed after the test.
 */
import {
  type APIRequestContext,
  type BrowserContext,
  type Page,
  type TestInfo,
  test as base,
  expect,
} from "@playwright/test";
import {
  BASE_URL,
  E2E_CONFIG,
  type E2eRole,
  storageStatePath,
} from "@/e2e/config";
import { WorkspaceApi } from "@/e2e/support/api";
import { installModelStandIns } from "@/e2e/support/models";
import { Workspace } from "@/e2e/support/workspace";

/** A pattern a message or URL is matched against: a substring or a regular expression. */
export type AllowedPattern = string | RegExp;

/** What the guard recorded during one test. */
export interface GuardRecord {
  console: string[];
  pageErrors: string[];
  requests: string[];
  /** Console warnings matching `reportedWarnings`: listed in the summary, never failing a test. */
  warnings: string[];
}

/** The guard of one test: what it recorded, and a way to allow more. */
export interface Guard {
  /**
   * Allows messages or request URLs matching the pattern for the rest of the test.
   *
   * @param pattern - Substring or expression.
   */
  allow: (pattern: AllowedPattern) => void;
  /**
   * Starts recording the pages of another context (the fixtures do it for their own).
   *
   * @param context - The context.
   */
  watch: (context: BrowserContext) => void;
  record: GuardRecord;
}

interface Fixtures {
  /** Patterns this test may produce on top of the configured ones. */
  allowErrors: AllowedPattern[];
  guard: Guard;
  /** Installs the language-model stand-ins on the test's own context. */
  models: void;
  api: WorkspaceApi;
  workspace: Workspace;
  /**
   * Opens another browser context signed in as the role (default: the suite's default role).
   *
   * @param role - The role.
   * @returns The context and a page in it.
   */
  openBrowser: (
    role?: E2eRole,
  ) => Promise<{ context: BrowserContext; page: Page }>;
}

const matches = (text: string, patterns: AllowedPattern[]): boolean =>
  patterns.some((pattern) =>
    typeof pattern === "string" ? text.includes(pattern) : pattern.test(text),
  );

/**
 * Attaches the guard's listeners to every page of a context, present and future.
 *
 * @param context - The context.
 * @param record - Where findings go.
 */
const watchContext = (context: BrowserContext, record: GuardRecord): void => {
  const watchPage = (page: Page) => {
    page.on("console", (message) => {
      if (message.type() === "warning") {
        if (
          E2E_CONFIG.reportedWarnings.some((pattern) =>
            message.text().includes(pattern),
          )
        )
          record.warnings.push(message.text().slice(0, 300));
        return;
      }
      if (message.type() !== "error") return;
      const location = message.location().url;
      record.console.push(
        `${message.text().slice(0, 600)}${location ? ` (${location})` : ""}`,
      );
    });
    page.on("pageerror", (error) =>
      record.pageErrors.push(
        [
          `${error.name}: ${error.message}`.slice(0, 400),
          ...(error.stack ?? "")
            .split("\n")
            .slice(1, 5)
            .map((line) => line.trim()),
        ].join(" ← "),
      ),
    );
    page.on("response", (response) => {
      if (response.status() >= 400)
        record.requests.push(
          `${response.status()} ${response.request().method()} ${response.url()}`,
        );
    });
    page.on("requestfailed", (failed) => {
      const reason = failed.failure()?.errorText ?? "failed";
      // Aborted by the page itself, or by the protected-case shield of the suite.
      if (
        reason === "net::ERR_ABORTED" ||
        reason === "net::ERR_BLOCKED_BY_CLIENT"
      )
        return;
      record.requests.push(`${reason} ${failed.method()} ${failed.url()}`);
    });
  };
  context.pages().forEach(watchPage);
  context.on("page", watchPage);
};

/**
 * Aborts every request of a context that names a protected case (`protectedCases` in `e2e.yaml`):
 * its API calls and its page address alike, so no test reaches a case people work in.
 *
 * @param context - The context.
 */
const shieldContext = async (context: BrowserContext): Promise<void> => {
  const ids = E2E_CONFIG.protectedCases;
  if (!ids.length) return;
  await context.route(
    (url) => ids.some((id) => url.pathname.split("/").includes(id)),
    (route) => route.abort("blockedbyclient"),
  );
};

/**
 * Attaches the record and fails the test on anything not allowed.
 *
 * @param record - What was recorded.
 * @param allowed - Every allowed pattern.
 * @param testInfo - The test.
 */
const settle = async (
  record: GuardRecord,
  allowed: { console: AllowedPattern[]; requests: AllowedPattern[] },
  testInfo: TestInfo,
): Promise<void> => {
  await testInfo.attach("guard", {
    body: JSON.stringify(record, null, 2),
    contentType: "application/json",
  });
  const unexpected = [
    ...record.console
      .filter((line) => !matches(line, allowed.console))
      .map((line) => `console: ${line}`),
    ...record.pageErrors
      .filter((line) => !matches(line, allowed.console))
      .map((line) => `page error: ${line}`),
    ...record.requests
      .filter((line) => !matches(line, allowed.requests))
      .map((line) => `request: ${line}`),
  ];
  if (testInfo.status === testInfo.expectedStatus)
    expect(unexpected, "unexpected browser errors").toEqual([]);
};

/**
 * Playwright's `test` with the guard fixture: every spec fails on a browser error or failed request
 * it did not list in `allowErrors`, except those naming a protected case, which the shield aborts.
 */
export const test = base.extend<Fixtures>({
  allowErrors: [[], { option: true }],
  guard: [
    async ({ context, allowErrors }, use, testInfo) => {
      const record: GuardRecord = {
        console: [],
        pageErrors: [],
        requests: [],
        warnings: [],
      };
      const extra: AllowedPattern[] = [...allowErrors];
      watchContext(context, record);
      await shieldContext(context);
      await use({
        allow: (pattern) => extra.push(pattern),
        watch: (other) => watchContext(other, record),
        record,
      });
      // A request the shield aborted, and what the page logs about it, name a protected case: the
      // shield at work (Auto Next may open one), never a broken workspace.
      const shielded = E2E_CONFIG.protectedCases;
      await settle(
        record,
        {
          console: [...E2E_CONFIG.allowedConsole, ...shielded, ...extra],
          requests: [...E2E_CONFIG.allowedRequests, ...shielded, ...extra],
        },
        testInfo,
      );
    },
    { auto: true },
  ],
  models: [
    async ({ context }, use) => {
      await installModelStandIns(context);
      await use();
      // A stand-in may still be answering a request the page no longer waits for; its calls to the
      // server end with the test, so the routes are dropped first.
      await context.unrouteAll({ behavior: "ignoreErrors" });
    },
    { auto: true },
  ],
  api: async ({ context }, use) => {
    await use(new WorkspaceApi(context.request as APIRequestContext));
  },
  workspace: async ({ page, api }, use) => {
    await use(new Workspace(page, api));
  },
  openBrowser: async ({ browser, guard }, use) => {
    const opened: BrowserContext[] = [];
    await use(async (role = E2E_CONFIG.defaultRole) => {
      const context = await browser.newContext({
        baseURL: BASE_URL,
        ignoreHTTPSErrors: true,
        viewport: E2E_CONFIG.viewport,
        storageState: storageStatePath(role),
        permissions: ["clipboard-read", "clipboard-write"],
        locale: "en-US",
      });
      opened.push(context);
      guard.watch(context);
      await shieldContext(context);
      await installModelStandIns(context);
      return { context, page: await context.newPage() };
    });
    for (const context of opened) {
      await context.unrouteAll({ behavior: "ignoreErrors" });
      await context.close();
    }
  },
});

export { expect };
