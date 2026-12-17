/**
 * @file modules/guard/config — the typed, validated `modules/guard/config.yaml` and its evaluator.
 * Every access decision is a rule there: role lists (`allow`, `deny`, `keep`) and a condition over
 * the case's state (`when`). `modules/guard` asks {@link evaluateGuardRule}; nothing else decides.
 */
import rawConfig from "@/modules/guard/config.yaml";
import { CASE_STATUSES } from "@/modules/worklist/config";

/** Every role a session can carry; the password used to sign in picks one. */
export const ROLES = ["radiologist", "tester", "admin"] as const;

/** One role. */
export type Role = (typeof ROLES)[number];

/** A case's status. */
export type CaseStatus = (typeof CASE_STATUSES)[number];

/** The case state a condition reads. */
export interface GuardState {
  /** Lifecycle status. */
  status: CaseStatus;
  /** Whether a Sign waits in the outbox (client only). */
  signQueued: boolean;
}

type StateField = keyof GuardState;

/** Values a list entry of each field may name; `null` for a flag. */
const STATE_FIELDS: Record<StateField, readonly string[] | null> = {
  status: CASE_STATUSES,
  signQueued: null,
};

/** What one field must be: set (`true`), exactly `false`, or one of the listed values. */
type Expected = boolean | readonly string[];

/** A condition over the case's state; `all`, `any` and `not` combine nested ones. */
export interface Condition {
  fields: Readonly<Partial<Record<StateField, Expected>>>;
  all: readonly Condition[];
  any: readonly Condition[] | null;
  not: Condition | null;
}

/** One validated rule; role lists hold roles, groups already expanded. */
export interface GuardRule {
  allow: readonly Role[] | null;
  deny: readonly Role[];
  keep: readonly Role[];
  when: Condition | null;
}

/** Every rule by name. */
export type GuardsConfig = Readonly<Record<string, GuardRule>>;

const GUARDS_FILE = "modules/guard/config.yaml";

/**
 * @param message - What is wrong, and where.
 * @param file - The file the wrong value was read from.
 * @throws Always.
 */
const fail = (message: string, file = GUARDS_FILE): never => {
  throw new Error(`[guard] ${file} ${message}`);
};

/**
 * @param value - Raw value.
 * @param where - Path for the error.
 * @param file - The file the value was read from, for the error.
 * @returns The mapping.
 * @throws When the value is no mapping.
 */
const readMapping = (
  value: unknown,
  where: string,
  file = GUARDS_FILE,
): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : fail(`\`${where}\` must be a mapping`, file);

/**
 * @param value - Raw value.
 * @param where - Path for the error.
 * @param file - The file the value was read from, for the error.
 * @returns The list of strings.
 * @throws When the value is no list of strings.
 */
const readNames = (
  value: unknown,
  where: string,
  file = GUARDS_FILE,
): string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string")
    ? value
    : fail(`\`${where}\` must be a list of names`, file);

/**
 * Reads a condition in the rules' `when` syntax, from the rules or from another config that states
 * one.
 *
 * @param value - Raw condition: state fields, `all`, `any`, `not`.
 * @param where - Path for the error.
 * @param file - The file the condition was read from, for the error; the rules' file by default.
 * @returns The condition.
 * @throws When the value is no mapping, names an unknown field or value, or a combinator has the
 *   wrong shape.
 */
export const readGuardCondition = (
  value: unknown,
  where: string,
  file = GUARDS_FILE,
): Condition => {
  const condition: {
    fields: Partial<Record<StateField, Expected>>;
    all: Condition[];
    any: Condition[] | null;
    not: Condition | null;
  } = { fields: {}, all: [], any: null, not: null };
  for (const [key, entry] of Object.entries(readMapping(value, where, file))) {
    const at = `${where}.${key}`;
    if (key === "all" || key === "any") {
      if (!Array.isArray(entry) || !entry.length)
        fail(`\`${at}\` must be a non-empty list`, file);
      condition[key] = (entry as unknown[]).map((item, index) =>
        readGuardCondition(item, `${at}[${index}]`, file),
      );
    } else if (key === "not")
      condition.not = readGuardCondition(entry, at, file);
    else if (key in STATE_FIELDS) {
      const allowed = STATE_FIELDS[key as StateField];
      if (typeof entry === "boolean")
        condition.fields[key as StateField] = entry;
      else {
        const names = readNames(entry, at, file);
        const unknown = allowed
          ? names.filter((name) => !allowed.includes(name))
          : names;
        if (unknown.length)
          fail(`\`${at}\` names unknown values: ${unknown.join(", ")}`, file);
        condition.fields[key as StateField] = names;
      }
    } else fail(`\`${at}\` is neither a state field nor all/any/not`, file);
  }
  return condition;
};

/**
 * Validates a raw configuration against the rule names the code asks.
 *
 * @param raw - The parsed YAML document.
 * @param ruleNames - Every rule the code asks; each must be declared exactly once.
 * @returns Every rule by name.
 * @throws On an unknown role, group, field or rule, a rule declared twice or not at all, or a value
 *   of the wrong shape.
 */
export const parseGuardsConfig = (
  raw: unknown,
  ruleNames: readonly string[],
): GuardsConfig => {
  const document = readMapping(raw, "(root)");
  const groups: Record<string, Role[]> = {};
  for (const [group, roles] of Object.entries(
    readMapping(document.groups ?? {}, "groups"),
  )) {
    const names = readNames(roles, `groups.${group}`);
    const unknown = names.filter((name) => !ROLES.includes(name as Role));
    if (unknown.length)
      fail(`\`groups.${group}\` names unknown roles: ${unknown.join(", ")}`);
    groups[group] = names as Role[];
  }
  const expand = (value: unknown, where: string): Role[] =>
    readNames(value, where).flatMap(
      (name) =>
        groups[name] ??
        (ROLES.includes(name as Role)
          ? [name as Role]
          : fail(`\`${where}\` names neither a group nor a role: ${name}`)),
    );
  const rules: Record<string, GuardRule> = {};
  for (const [area, declared] of Object.entries(
    readMapping(document.features, "features"),
  ))
    for (const [name, value] of Object.entries(
      readMapping(declared, `features.${area}`),
    )) {
      const at = `features.${area}.${name}`;
      if (!ruleNames.includes(name))
        fail(`\`${at}\` is not a rule the code asks`);
      if (rules[name]) fail(`\`${at}\` is declared twice`);
      const rule = readMapping(value, at);
      const unknownKeys = Object.keys(rule).filter(
        (key) => !["allow", "deny", "keep", "when"].includes(key),
      );
      if (unknownKeys.length)
        fail(`\`${at}\` carries unknown keys: ${unknownKeys.join(", ")}`);
      rules[name] = {
        allow:
          rule.allow === undefined ? null : expand(rule.allow, `${at}.allow`),
        deny: rule.deny === undefined ? [] : expand(rule.deny, `${at}.deny`),
        keep: rule.keep === undefined ? [] : expand(rule.keep, `${at}.keep`),
        when:
          rule.when === undefined
            ? null
            : readGuardCondition(rule.when, `${at}.when`),
      };
    }
  const missing = ruleNames.filter((name) => !rules[name]);
  if (missing.length) fail(`declares no rule for: ${missing.join(", ")}`);
  return rules;
};

/**
 * @param expected - What the field must be.
 * @param value - What it is.
 * @returns Whether it matches: truthy for `true`, exactly `false` for `false`, listed for a list.
 */
const matches = (expected: Expected, value: unknown): boolean =>
  typeof expected === "boolean"
    ? expected
      ? Boolean(value)
      : value === false
    : expected.includes(String(value ?? ""));

/**
 * Whether a condition ({@link readGuardCondition}) holds for a case.
 *
 * @param condition - The condition.
 * @param state - The case's state; absent fields read as `undefined`.
 * @returns Whether it holds.
 */
export const holdsGuardCondition = (
  condition: Condition,
  state: Partial<GuardState>,
): boolean =>
  (Object.entries(condition.fields) as [StateField, Expected][]).every(
    ([field, expected]) => matches(expected, state[field]),
  ) &&
  condition.all.every((nested) => holdsGuardCondition(nested, state)) &&
  (!condition.any ||
    condition.any.some((nested) => holdsGuardCondition(nested, state))) &&
  (!condition.not || !holdsGuardCondition(condition.not, state));

/**
 * Evaluates one rule.
 *
 * @param rule - The rule.
 * @param context.state - The case's state; `null`/absent reads every field as `undefined`.
 * @param context.role - The user's role. A rule with a role list fails while it is absent; a rule
 *   without one never reads it.
 * @returns Whether the rule passes.
 */
export const evaluateGuardRule = (
  rule: GuardRule,
  { state, role }: { state?: Partial<GuardState> | null; role?: string | null },
): boolean => {
  if (rule.allow !== null || rule.deny.length || rule.keep.length) {
    if (!role) return false;
    if (rule.allow && !rule.allow.includes(role as Role)) return false;
    if (rule.deny.includes(role as Role) && !rule.keep.includes(role as Role))
      return false;
  }
  return !rule.when || holdsGuardCondition(rule.when, state ?? {});
};

/** The shipped document, unvalidated; `modules/guard` validates it against its rule names. */
export const GUARDS_DOCUMENT: unknown = rawConfig;
