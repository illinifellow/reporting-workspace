/**
 * @file Guard rules: the shipped table answers the role and case-state questions the client and the
 * server ask, and a malformed table fails at load instead of granting or refusing by accident.
 */
import { createGuard, GUARD_TYPES, roleRulesOf } from "@/modules/guard";
import { parseGuardsConfig } from "@/modules/guard/config";

describe("shipped rules", () => {
  /** A role sees only the tools meant for it; the server lists exactly these as capabilities. */
  it("gives each role its own tools", () => {
    expect(roleRulesOf("radiologist")).not.toContain("demo.reset");
    expect(roleRulesOf("tester")).toContain("demo.reset");
    expect(roleRulesOf("tester")).not.toContain("diagnostics");
    expect(roleRulesOf("admin")).toContain("diagnostics");
  });

  /** An unknown role (session not loaded) may do nothing a role rule guards. */
  it("refuses role rules while the role is unknown", () => {
    expect(createGuard(null)("cases.read")).toBe(false);
  });

  /** Editing stops at Sign, also while the Sign still waits offline; Reopen is its mirror. */
  it("lets the report change only before it is signed", () => {
    const guard = createGuard();
    expect(guard("report.edit", { status: "draft" })).toBe(true);
    expect(guard("report.edit", { status: "unread" })).toBe(true);
    expect(guard("report.edit", { status: "on_hold" })).toBe(false);
    expect(guard("report.edit", { status: "draft", signQueued: true })).toBe(
      false,
    );
    expect(guard("report.reopen", { status: "on_hold" })).toBe(true);
    expect(guard("report.reopen", { status: "draft", signQueued: true })).toBe(
      true,
    );
    expect(guard("report.reopen", { status: "signed" })).toBe(false);
  });
});

describe("validation", () => {
  const valid = {
    groups: { all: ["radiologist", "tester", "admin"] },
    features: { area: { one: { allow: ["all"] } } },
  };

  /** Every rule the code asks must exist, or a check would silently pass as undefined. */
  it("throws on a missing rule", () => {
    expect(() => parseGuardsConfig(valid, ["one", "two"])).toThrow(
      /declares no rule for: two/,
    );
  });

  /** A typo in a role or status must not widen or narrow access unnoticed. */
  it("throws on unknown roles and statuses", () => {
    expect(() =>
      parseGuardsConfig(
        { features: { area: { one: { allow: ["radiolgist"] } } } },
        ["one"],
      ),
    ).toThrow(/neither a group nor a role/);
    expect(() =>
      parseGuardsConfig(
        { features: { area: { one: { when: { status: ["done"] } } } } },
        ["one"],
      ),
    ).toThrow(/unknown values: done/);
  });

  /** The shipped file declares every rule the code asks. */
  it("covers every rule the code asks", () => {
    const guard = createGuard("admin");
    GUARD_TYPES.forEach((type) => expect(typeof guard(type)).toBe("boolean"));
  });
});
