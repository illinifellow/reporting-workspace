/**
 * Targeted capture of console output that a test deliberately provokes.
 *
 * Part of the Jest support layer (`test/`), alongside `test/setupTests.ts` and
 * `test/mocks/`. It exists because several product modules warn or report on
 * their defensive branches — `[dock] resizeSplit: ignoring resize …`,
 * `[paneLayout] discarded geometry …`, `[cache] refused to
 * overwrite …` — and the tests that exercise those branches printed the
 * output into the Jest report, where it read as a failure in a passing run and
 * buried genuine warnings from elsewhere.
 *
 * The naive remedy — a blanket `jest.spyOn(console, "warn").mockImplementation()`
 * in the global setup — is worse than the noise: it hides every unexpected
 * warning in the entire suite, including the ones that signal real defects.
 * This helper is the opposite of that. It is installed per describe block, it
 * silences only the method asked for, only for the tests in that block, and it
 * REFUSES to swallow anything: output that no assertion consumed fails the
 * test that produced it. Capturing is therefore also verifying — a module that
 * silently stops warning breaks its test instead of quietly passing.
 *
 * Depends on Jest globals (`beforeEach`, `afterEach`, `jest.spyOn`), so it may
 * only be imported from test files. Depended on by every test that asserts on
 * an expected console message.
 */

/**
 * Console methods this helper is allowed to intercept.
 *
 * Deliberately limited to the two diagnostic channels product code uses for
 * defensive branches. `console.log` is excluded: it is not a diagnostic in this
 * codebase, and intercepting it would invite tests to hide debug output rather
 * than delete it.
 */
export type CapturedConsoleMethod = "warn" | "error";

/**
 * Handle returned by {@link captureConsole}, used by a test to consume the
 * messages its subject emitted.
 */
export interface ConsoleCapture {
  /**
   * Returns every message captured since the previous drain, in emission
   * order, and empties the buffer.
   *
   * Draining is what marks the output as expected: anything left in the buffer
   * when the test ends fails that test. A test therefore drains once per
   * provoked message batch and asserts on the result.
   *
   * @returns The captured messages, each one call's arguments joined by a
   *   single space. Empty when the subject emitted nothing since the last
   *   drain — which is itself assertable, and is the way to prove a branch
   *   stays quiet.
   */
  drain: () => string[];
}

/**
 * Renders one console argument as the string the assertions match against.
 *
 * Product code passes an `Error` as the trailing argument of its diagnostics
 * (`console.error("[storage] … failed", error)`), and `String(error)` already
 * yields `"Error: message"`, which is what a test wants to match. Everything
 * else is stringified plainly; objects become `[object Object]`, which is
 * intentional — a test that needs to inspect structured payload should assert
 * on the subject's state, not on the shape of its log line.
 *
 * @param value - One argument of a single console call. Any type, including
 *   `undefined` and `null`, which render as `"undefined"` and `"null"` rather
 *   than being dropped, so an accidental `console.warn(undefined)` stays
 *   visible instead of vanishing into an empty string.
 * @returns The argument's string form.
 */
const formatConsoleArgument = (value: unknown): string =>
  value instanceof Error ? `${value.name}: ${value.message}` : String(value);

/**
 * Installs a scoped interceptor for one console method over the enclosing
 * describe block, and returns the handle used to assert on what was captured.
 *
 * Call it at describe scope (or file scope, to cover the whole file); it
 * registers its own `beforeEach`/`afterEach`, so no wiring is needed at the
 * call site beyond keeping the returned handle. The spy is installed fresh
 * before each test and fully restored after it, so tests outside the block —
 * and tests inside it that provoke nothing — keep the real console and remain
 * able to surface unexpected output.
 *
 * The buffer is asserted empty in `afterEach`. A test that provokes a message
 * and never drains it fails with the text of the message, which is how an
 * unexpected warning from an unrelated code path announces itself instead of
 * being absorbed by a spy installed for a different message entirely.
 *
 * @param method - Which diagnostic channel to intercept — `"warn"` or
 *   `"error"`. Only that one is touched; the other keeps printing, so a test
 *   capturing warnings still shows an unexpected error. Capturing both
 *   requires two calls, each with its own handle, which keeps the two
 *   expectations separately assertable.
 * @returns A {@link ConsoleCapture} whose `drain` yields the messages emitted
 *   since the last drain within the current test. The handle is stable across
 *   tests; its buffer is reset before each one, so a message can never leak
 *   from one test into another's assertions.
 */
export const captureConsole = (
  method: CapturedConsoleMethod,
): ConsoleCapture => {
  let captured: string[] = [];
  let restoreConsole: (() => void) | null = null;
  beforeEach(() => {
    captured = [];
    const spy = jest
      .spyOn(console, method)
      .mockImplementation((...args: unknown[]) => {
        captured.push(args.map(formatConsoleArgument).join(" "));
      });
    restoreConsole = () => spy.mockRestore();
  });
  afterEach(() => {
    const undrained = captured;
    captured = [];
    restoreConsole?.();
    restoreConsole = null;
    if (undrained.length > 0)
      throw new Error(
        `Unasserted console.${method} output — drain and assert it, or fix what emitted it:\n${undrained
          .map((message) => `  • ${message}`)
          .join("\n")}`,
      );
  });
  return { drain: () => captured.splice(0, captured.length) };
};
