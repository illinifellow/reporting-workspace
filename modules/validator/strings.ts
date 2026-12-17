/**
 * Copy of the report validator, resolved per locale.
 */
import { defineStrings } from "@/modules/i18n";
import rawStrings from "@/modules/validator/strings.yaml";

/** Validator copy of one locale. */
export interface ValidatorStrings {
  errorsGroup: string;
  warningsGroup: string;
  warnings: Record<string, { title: string; body: string }>;
  goTo: string;
  /** Labels of the edits the Checks panel proposes for sign checks and warnings. */
  proposals: {
    addHistory: string;
    fillHistory: string;
    writeHistory: string;
    fromCaseHint: string;
    addConclusion: string;
    writeConclusion: string;
    generateConclusion: string;
    writeCaption: string;
    textAbove: string;
    textBelow: string;
  };
}

/** Resolver of the validator copy. */
export const resolveValidatorStrings = defineStrings<ValidatorStrings>(
  rawStrings,
  "modules/validator/strings.yaml",
);
