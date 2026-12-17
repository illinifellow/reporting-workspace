/**
 * @file The guard's parser and evaluator: the configuration decides, the code only evaluates, and a
 * malformed table fails at load instead of granting or refusing by accident.
 */
import rawConfig from "@/modules/guard/config.yaml";
import {
  evaluateGuardRule,
  parseGuardsConfig,
  readGuardCondition,
  type GuardState,
} from "@/modules/guard/config";
import { GUARD_TYPES, GUARDS_CONFIG } from "@/modules/guard";

/** The configuration decides, the code only evaluates. */
describe("the configuration decides, not the code", () => {
  /**
   * @param features - The `features` section of a document.
   * @param groups - Its `groups`.
   * @returns The parsed rules, against a code that asks for one rule, `R`.
   */
  const parse = (features: unknown, groups: unknown = {}) =>
    parseGuardsConfig({ groups, features }, ["R"]);

  /** Pins the parsed configuration equal to the file; fails when parsing changes it. */
  it("is what the file on disk says", () => {
    expect(GUARDS_CONFIG).toEqual(parseGuardsConfig(rawConfig, GUARD_TYPES));
  });

  /** Pins a rule withheld from the named group; fails when the code decides. */
  it("withholds a rule from whichever group the configuration names", () => {
    const { R } = parse(
      { area: { R: { deny: ["outside"] } } },
      {
        outside: ["radiologist"],
      },
    );
    expect(evaluateGuardRule(R, { role: "radiologist" })).toBe(false);
    expect(evaluateGuardRule(R, { role: "tester" })).toBe(true);
  });

  /** Pins demo reset moved to every reader by editing data alone; fails when the code holds it. */
  it("moves a shipped rule to another group by editing data alone", () => {
    const shipped = rawConfig as {
      groups: unknown;
      features: Record<string, Record<string, unknown>>;
    };
    const rules = parseGuardsConfig(
      {
        groups: shipped.groups,
        features: {
          ...shipped.features,
          tools: { "demo.reset": { allow: ["readers"] } },
        },
      },
      GUARD_TYPES,
    );
    expect(
      evaluateGuardRule(rules["demo.reset"], { role: "radiologist" }),
    ).toBe(true);
  });

  /** Pins keep over deny and failure while the role is unknown; fails when either is reversed. */
  it("lets keep outrank deny, and fails a role rule while the role is unknown", () => {
    const { R } = parse({
      area: { R: { deny: ["tester", "admin"], keep: ["admin"] } },
    });
    expect(evaluateGuardRule(R, { role: "tester" })).toBe(false);
    expect(evaluateGuardRule(R, { role: "admin" })).toBe(true);
    expect(evaluateGuardRule(R, { role: "radiologist" })).toBe(true);
    expect(evaluateGuardRule(R, {})).toBe(false);
  });

  /** Pins a rule with no role list reading no role; fails when it demands one. */
  it("never reads the role for a rule without role lists", () => {
    const { R } = parse({ area: { R: { when: { status: ["draft"] } } } });
    expect(evaluateGuardRule(R, { state: { status: "draft" } })).toBe(true);
  });

  /** Pins `all`, `any`, `not`, lists and exact false; fails when one evaluates wrong. */
  it("evaluates all, any, not, lists and exact false", () => {
    const { R } = parse({
      area: {
        R: {
          when: {
            any: [
              { status: ["unread"] },
              { all: [{ status: ["draft"] }, { signQueued: false }] },
            ],
            not: { status: ["signed"] },
          },
        },
      },
    });
    const at = (state: Partial<GuardState>) => evaluateGuardRule(R, { state });
    expect(at({ status: "unread" })).toBe(true);
    expect(at({ status: "draft", signQueued: false })).toBe(true);
    expect(at({ status: "draft" })).toBe(false);
    expect(at({ status: "on_hold" })).toBe(false);
    expect(at({})).toBe(false);
  });

  /** Pins each malformed document refused with its message; fails when one passes. */
  it.each([
    [
      { groups: { g: ["nobody"] }, features: { a: { R: {} } } },
      "`groups.g` names unknown roles: nobody",
    ],
    [
      { features: { a: { R: { allow: ["nobody"] } } } },
      "names neither a group nor a role: nobody",
    ],
    [
      { features: { a: { R: {}, X: {} } } },
      "`features.a.X` is not a rule the code asks",
    ],
    [
      { features: { a: { R: {} }, b: { R: {} } } },
      "`features.b.R` is declared twice",
    ],
    [{ features: { a: {} } }, "declares no rule for: R"],
    [
      { features: { a: { R: { when: { nowhere: true } } } } },
      "is neither a state field nor all/any/not",
    ],
    [
      { features: { a: { R: { when: { status: ["done"] } } } } },
      "names unknown values: done",
    ],
    [
      { features: { a: { R: { when: { any: [] } } } } },
      "must be a non-empty list",
    ],
    [{ features: { a: { R: { grant: [] } } } }, "carries unknown keys: grant"],
  ])("throws on a configuration the code cannot honour: %j", (raw, message) => {
    expect(() => parseGuardsConfig(raw, ["R"])).toThrow(message);
  });

  /** Pins a condition from another config blamed on that file; fails when the error misleads. */
  it("names the file a malformed condition came from", () => {
    expect(() =>
      readGuardCondition({ status: ["done"] }, "requires", "other.yaml"),
    ).toThrow("[guard] other.yaml `requires.status` names unknown values");
  });
});
