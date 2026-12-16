/**
 * @file Reporter writing `summary.md` into the run's folder: the totals and wall time, then one
 * block per test with its result, duration, every step with its duration, and the console errors,
 * page errors and failed requests the guard recorded (allowed ones included, marked by the test's
 * result). Read after a run without opening the HTML report.
 */
import fs from "node:fs";
import path from "node:path";
import type {
  FullResult,
  Reporter,
  TestCase,
  TestResult,
  TestStep,
} from "@playwright/test/reporter";
import { RUN_DIR } from "@/e2e/config";
import type { GuardRecord } from "@/e2e/support/fixtures";

interface Entry {
  title: string;
  status: string;
  durationMs: number;
  steps: string[];
  error: string | null;
  guard: GuardRecord | null;
}

/** Terminal colour codes in error messages. */
// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\u001b\[[0-9;]*m/g;

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/**
 * Flattens a test's user steps (`test.step` and expectations) into indented lines.
 *
 * @param steps - Top-level steps.
 * @param depth - Indentation level.
 * @returns The lines.
 */
const stepLines = (steps: TestStep[], depth = 0): string[] =>
  steps
    .filter(
      (step) => step.category === "test.step" || step.category === "expect",
    )
    .flatMap((step) => [
      `${"  ".repeat(depth)}- ${step.error ? "FAILED " : ""}${step.title} (${seconds(step.duration)})`,
      ...stepLines(step.steps, depth + 1),
    ]);

/** Collects every test's result and writes the summary when the run ends. */
export default class SummaryReporter implements Reporter {
  private readonly entries: Entry[] = [];
  private readonly startedAt = Date.now();

  onTestEnd(test: TestCase, result: TestResult): void {
    const attachment = result.attachments.find(
      (entry) => entry.name === "guard",
    );
    this.entries.push({
      title: test.titlePath().slice(2).join(" › "),
      status: result.status,
      durationMs: result.duration,
      steps: stepLines(result.steps),
      error:
        result.error?.message
          ?.replace(ANSI_PATTERN, "")
          .split("\n")
          .slice(0, 20)
          .join("\n") ?? null,
      guard: attachment?.body
        ? (JSON.parse(attachment.body.toString()) as GuardRecord)
        : null,
    });
  }

  onEnd(result: FullResult): void {
    const count = (status: string) =>
      this.entries.filter((entry) => entry.status === status).length;
    const lines = [
      "# E2E summary",
      "",
      `- result: ${result.status}`,
      `- wall time: ${seconds(Date.now() - this.startedAt)}`,
      `- tests: ${this.entries.length} (passed ${count("passed")}, failed ${count("failed")}, timed out ${count("timedOut")}, skipped ${count("skipped")})`,
      "",
    ];
    for (const entry of this.entries) {
      lines.push(
        `## ${entry.status === "passed" ? "passed" : entry.status.toUpperCase()} · ${entry.title} (${seconds(entry.durationMs)})`,
        "",
      );
      if (entry.error) lines.push("```text", entry.error, "```", "");
      if (entry.steps.length) lines.push(...entry.steps, "");
      const guard = entry.guard;
      if (
        guard &&
        guard.console.length + guard.pageErrors.length + guard.requests.length
      ) {
        lines.push("Browser errors:", "");
        for (const line of guard.console) lines.push(`- console: ${line}`);
        for (const line of guard.pageErrors)
          lines.push(`- page error: ${line}`);
        for (const line of guard.requests) lines.push(`- request: ${line}`);
        lines.push("");
      }
    }
    fs.mkdirSync(RUN_DIR, { recursive: true });
    fs.writeFileSync(path.join(RUN_DIR, "summary.md"), lines.join("\n"));
  }
}
