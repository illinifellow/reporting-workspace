/**
 * @file The shipped rules: each role gets exactly its own tools, the report changes only before
 * Sign, leaving a case asks only while it waits for this reader's Sign, and a condition stated
 * elsewhere answers like a rule. Fails when a role widens or narrows, or a case-state window moves.
 */
import {
  caseGuard,
  createGuard,
  GUARD_TYPES,
  isGuardConditionMet,
  ROLE_RULES,
  ROLES,
  roleRulesOf,
  selectGuard,
} from "@/modules/guard";
import { readGuardCondition } from "@/modules/guard/config";
import type { RootState } from "@/store/state";

describe("role rules", () => {
  /** Pins every reader on his own cases, settings and stats; fails when a reader loses one. */
  it("gives every role its own cases, settings and stats", () => {
    for (const role of ROLES)
      expect(roleRulesOf(role)).toEqual(
        expect.arrayContaining([
          "cases.read",
          "cases.write",
          "report.sign",
          "settings.own",
          "stats.own",
        ]),
      );
  });

  /** Pins demo reset to every reader of the demo; fails when a role that reads cases may not reset it. */
  it("lets every reader reset the demo data", () => {
    expect(roleRulesOf("radiologist")).toContain("demo.reset");
    expect(roleRulesOf("tester")).toContain("demo.reset");
    expect(roleRulesOf("admin")).toContain("demo.reset");
  });

  /** Pins the capability list to role rules only; fails when a case-state rule leaks into it. */
  it("lists only role rules as capabilities", () => {
    expect(roleRulesOf("admin")).toEqual([...ROLE_RULES]);
  });

  /** Pins an unknown role (session not loaded) to nothing; fails when a role rule passes. */
  it("refuses role rules while the role is unknown", () => {
    for (const rule of ROLE_RULES) expect(caseGuard(rule)).toBe(false);
    expect(createGuard("nobody")("cases.read")).toBe(false);
  });

  /** Pins the selector's guard equal to `createGuard`; fails when the two paths drift. */
  it("serves sagas the same guard through selectGuard", () => {
    for (const role of ROLES) {
      const fromState = selectGuard({
        user: { data: { role } },
      } as unknown as RootState);
      for (const type of GUARD_TYPES)
        expect(fromState(type)).toBe(createGuard(role)(type));
    }
  });
});

describe("case-state rules", () => {
  /** Editing (and Sign) stops at Sign, also while the Sign still waits offline. */
  it("lets the report change only before it is signed", () => {
    expect(caseGuard("report.edit", { status: "draft" })).toBe(true);
    expect(caseGuard("report.edit", { status: "unread" })).toBe(true);
    expect(caseGuard("report.edit", { status: "on_hold" })).toBe(false);
    expect(caseGuard("report.edit", { status: "signed" })).toBe(false);
    expect(
      caseGuard("report.edit", { status: "draft", signQueued: true }),
    ).toBe(false);
  });

  /** Reopen is the mirror of edit: a hold, or a Sign still queued. */
  it("reopens a held report or a queued Sign", () => {
    expect(caseGuard("report.reopen", { status: "on_hold" })).toBe(true);
    expect(
      caseGuard("report.reopen", { status: "draft", signQueued: true }),
    ).toBe(true);
    expect(caseGuard("report.reopen", { status: "draft" })).toBe(false);
    expect(caseGuard("report.reopen", { status: "signed" })).toBe(false);
  });

  /** Pins the leave question to a draft with no Sign pressed; fails when it asks too often or never. */
  it("asks before leaving only a draft that waits for Sign", () => {
    expect(caseGuard("report.leaveAsksSign", { status: "draft" })).toBe(true);
    expect(
      caseGuard("report.leaveAsksSign", { status: "draft", signQueued: true }),
    ).toBe(false);
    expect(caseGuard("report.leaveAsksSign", { status: "unread" })).toBe(false);
    expect(caseGuard("report.leaveAsksSign", { status: "on_hold" })).toBe(
      false,
    );
  });

  /** Pins every case-state rule answering for every role alike; fails when one reads the role. */
  it("answers case-state rules for every role alike", () => {
    const state = { status: "draft" as const };
    for (const role of ROLES)
      for (const rule of ["report.edit", "report.leaveAsksSign"] as const)
        expect(createGuard(role)(rule, state)).toBe(caseGuard(rule, state));
  });
});

describe("conditions stated elsewhere", () => {
  /** Pins a foreign condition evaluated by the rules' syntax; fails when it answers differently. */
  it("answers a condition read in the rules' syntax", () => {
    const condition = readGuardCondition(
      { status: ["on_hold", "signed"] },
      "requires",
      "other.yaml",
    );
    expect(isGuardConditionMet(condition, { status: "signed" })).toBe(true);
    expect(isGuardConditionMet(condition, { status: "draft" })).toBe(false);
    expect(isGuardConditionMet(condition)).toBe(false);
  });
});
