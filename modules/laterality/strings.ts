/**
 * Copy of the laterality check, resolved per locale.
 */
import { defineStrings } from "@/modules/i18n";
import rawStrings from "@/modules/laterality/strings.yaml";

/** Copy of one rule. */
export interface LateralityRuleStrings {
  title: string;
  body: string;
  /** Copy of each fix by its label key (`fix` is the hint of the Fix button; others are buttons). */
  fixes?: Record<string, string>;
}

/** Laterality copy of one locale. */
export interface LateralityStrings {
  group: string;
  rules: Record<string, LateralityRuleStrings>;
  sections: Record<string, string>;
  structures: Record<string, string>;
}

/** Resolver of the laterality copy. */
export const resolveLateralityStrings = defineStrings<LateralityStrings>(
  rawStrings,
  "modules/laterality/strings.yaml",
);
