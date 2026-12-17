/**
 * @file Sign-in: the password decides the role, a wrong password is refused with a plain message,
 * and repeated failures from one address make the next attempt wait.
 *
 * Chain step: the door before the chain. Every other spec starts signed in from the stored session;
 * this spec proves the sign-in itself, with a few real attempts, because the server allows only a
 * limited number per address.
 *
 * Breaks when the sign-in page stops opening the workspace, opens it under another role than the
 * password names, accepts a wrong password, or lets an address keep guessing without waiting. Each
 * test signs in from an address of its own, so the server's per-address limits never leak between
 * tests.
 */
import type { Browser, BrowserContext } from "@playwright/test";
import {
  BASE_URL,
  clientAddress,
  E2E_CONFIG,
  type E2eRole,
  passwordOf,
} from "@/e2e/config";
import { expect, type Guard, test } from "@/e2e/support/fixtures";

/** Client addresses of this spec, apart from the setup's (1–3). */
const ADDRESS_BASE = 1000 + (Date.now() % 20000);

/**
 * Opens a signed-out browser context whose requests come from its own address.
 *
 * @param browser - The browser.
 * @param guard - The test's guard, which records the context's pages too.
 * @param index - Picks the address.
 * @returns The context.
 */
const signedOutContext = async (
  browser: Browser,
  guard: Guard,
  index: number,
): Promise<BrowserContext> => {
  const context = await browser.newContext({
    baseURL: BASE_URL,
    ignoreHTTPSErrors: true,
    viewport: E2E_CONFIG.viewport,
    locale: "en-US",
    storageState: { cookies: [], origins: [] },
    extraHTTPHeaders: {
      "x-forwarded-for": clientAddress(ADDRESS_BASE + index),
    },
  });
  guard.watch(context);
  return context;
};

const ROLES = Object.keys(E2E_CONFIG.roles) as E2eRole[];

for (const [index, role] of ROLES.entries())
  /** The role's password opens the workspace as John Doe in that role. */
  test(`signs in as ${role}`, async ({ browser, guard }) => {
    const context = await signedOutContext(browser, guard, index);
    const page = await context.newPage();
    await page.goto("/login");
    await page.getByLabel("Password").fill(passwordOf(role));
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByRole("button", { name: `John Doe · ${role}` }),
    ).toBeVisible({ timeout: E2E_CONFIG.timeouts.navigation });
    await expect(page).not.toHaveURL(/\/login/);
    await context.close();
  });

test.describe("refusals", () => {
  /** A wrong password keeps the sign-in page, says so and clears the field. */
  test("refuses a wrong password", async ({ browser, guard }) => {
    guard.allow("401");
    guard.allow("the server responded with a status of 401");
    const context = await signedOutContext(browser, guard, 10);
    const page = await context.newPage();
    await page.goto("/");
    await expect(page).toHaveURL(/\/login/);
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveText(
      "That password is not correct. Please check it and try again.",
    );
    await expect(page.getByLabel("Password")).toHaveValue("");
    await expect(page).toHaveURL(/\/login/);
    await context.close();
  });

  /**
   * After the free failures an address must wait: the next attempt is refused with the wait in
   * seconds, and Continue stays disabled until it ends.
   */
  test("makes repeated failures wait", async ({ browser, guard, api }) => {
    guard.allow(/\b(401|429)\b/);
    const index = 11;
    const address = clientAddress(ADDRESS_BASE + index);
    const context = await signedOutContext(browser, guard, index);
    const page = await context.newPage();
    await page.goto("/login");
    await page.getByLabel("Password").fill("one-more-guess");
    let last = { status: 0, retryAfter: null as string | null };
    for (let attempt = 0; attempt < 4; attempt += 1)
      last = await api.trySignIn("still-not-the-password", address);
    expect(last.status).toBe(401);
    expect(Number(last.retryAfter)).toBeGreaterThan(0);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveText(
      /Too many attempts\. Please wait \d+ seconds before trying again\./,
    );
    await page.getByLabel("Password").fill("one-more-guess");
    await expect(page.getByRole("button", { name: "Sign in" })).toBeDisabled();
    await context.close();
  });
});
