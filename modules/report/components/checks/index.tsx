/**
 * The Checks panel: everything worth a look before signing, grouped — sign checks the server
 * enforces (block Sign), validator warnings, laterality remarks, AI review suggestions. Every item is
 * a card with "Show" (jumps to the place) and its actions: Fix (an unambiguous laterality fix) or
 * Apply (an AI suggestion), and Dismiss. A click on a highlighted phrase in the text opens its card.
 * A legend of the highlight kinds sits at the bottom.
 */
import { useEffect, useRef } from "react";
import { assistActions } from "@/modules/assist/reducer";
import { formatUiString, useStrings } from "@/modules/i18n";
import type { LateralityIssue } from "@/modules/laterality/analyze";
import { lateralityActions } from "@/modules/laterality/reducer";
import { selectOpenLateralityIssues } from "@/modules/laterality/selectors";
import { resolveLateralityStrings } from "@/modules/laterality/strings";
import { CheckCard } from "@/modules/report/components/checks/card";
import styles from "@/modules/report/components/checks/index.module.scss";
import { SidePanel } from "@/modules/report/components/sidePanel";
import { focusBlock, selectByQuote } from "@/modules/report/editor/bridge";
import { reportActions } from "@/modules/report/reducer";
import { selectReport, selectValidation } from "@/modules/report/selectors";
import { resolveReportStrings } from "@/modules/report/strings";
import { SIGN_CHECK_CONFIG } from "@/modules/signcheck";
import { resolveValidatorStrings } from "@/modules/validator/strings";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** Prefixes of the highlight ids of each source (see the laterality and assist sagas). */
const LATERALITY_PREFIX = "laterality:";
const ASSIST_PREFIX = "assist:";

/**
 * Fills a laterality remark's copy.
 *
 * @param issue - The remark.
 * @param strings - Laterality copy.
 * @returns Its title, body and fix label.
 */
const lateralityCopy = (
  issue: LateralityIssue,
  strings: ReturnType<typeof resolveLateralityStrings>,
) => {
  const rule = strings.rules[issue.rule];
  const params = {
    ...issue.params,
    structure:
      strings.structures[issue.params.structure] ?? issue.params.structure,
    section: strings.sections[issue.params.section] ?? issue.params.section,
  };
  return {
    title: rule.title,
    body: formatUiString(rule.body, params),
    fix: rule.fix ? formatUiString(rule.fix, params) : undefined,
  };
};

/** @returns The Checks panel. */
export const ChecksPanel = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveReportStrings);
  const lateralityStrings = useStrings(resolveLateralityStrings);
  const validatorStrings = useStrings(resolveValidatorStrings);
  const report = useAppSelector(selectReport);
  const validation = useAppSelector(selectValidation);
  const laterality = useAppSelector(selectOpenLateralityIssues);
  const suggestions = useAppSelector((state) => state.assist.data.suggestions);
  const editable =
    report.data.caseStatus !== "on_hold" && report.data.caseStatus !== "signed";
  const focused = report.ui.focusedCheck;
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focused) return;
    body.current
      ?.querySelector(`[data-check-id="${CSS.escape(focused)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [focused]);
  const describe = (code: string) =>
    SIGN_CHECK_CONFIG.rules.find((rule) => rule.code === code)?.description ??
    code;
  // The server's refusal can name a rule the client copy has not caught (an older text).
  const errors = [
    ...validation.errors,
    ...report.ui.signIssues
      .filter(
        (issue) =>
          !validation.errors.some((error) => error.code === issue.code),
      )
      .map((issue) => ({ ...issue, description: describe(issue.code) })),
  ];
  const count =
    errors.length +
    validation.warnings.length +
    laterality.length +
    suggestions.length;
  return (
    <SidePanel
      title={strings.panels.checks}
      badge={count || undefined}
      closeLabel={strings.panels.close}
      onClose={() => dispatch(reportActions.SET_PANEL(null))}
      footer={
        <div className={styles.legend} aria-label={strings.panels.legendTitle}>
          <span className={styles.legendAdded}>
            {strings.panels.legendAdded}
          </span>
          <span className={styles.legendRecheck}>
            {strings.panels.legendRecheck}
          </span>
        </div>
      }
    >
      <div ref={body} className={styles.groups}>
        {count === 0 ? (
          <p className={styles.empty}>{strings.panels.emptyChecks}</p>
        ) : null}
        {errors.length ? (
          <section className={styles.group}>
            <h3 className={styles.groupTitle}>{strings.panels.errorsGroup}</h3>
            {errors.map((error) => (
              <CheckCard
                key={error.code}
                tone={"error"}
                title={error.description}
                showLabel={strings.panels.show}
                onShow={
                  error.blockIndex === null
                    ? undefined
                    : () => focusBlock(error.blockIndex as number)
                }
              />
            ))}
          </section>
        ) : null}
        {validation.warnings.length ? (
          <section className={styles.group}>
            <h3 className={styles.groupTitle}>
              {strings.panels.warningsGroup}
            </h3>
            {validation.warnings.map((warning) => (
              <CheckCard
                key={warning.id}
                tone={"warning"}
                title={validatorStrings.warnings[warning.code].title}
                body={validatorStrings.warnings[warning.code].body}
                showLabel={strings.panels.show}
                onShow={() => focusBlock(warning.blockIndex)}
              />
            ))}
          </section>
        ) : null}
        {laterality.length ? (
          <section className={styles.group}>
            <h3 className={styles.groupTitle}>{lateralityStrings.group}</h3>
            {laterality.map((issue) => {
              const copy = lateralityCopy(issue, lateralityStrings);
              return (
                <CheckCard
                  key={issue.id}
                  id={`${LATERALITY_PREFIX}${issue.id}`}
                  focused={focused === `${LATERALITY_PREFIX}${issue.id}`}
                  tone={issue.severity === "info" ? "info" : "warning"}
                  title={copy.title}
                  body={copy.body}
                  showLabel={strings.panels.show}
                  onShow={
                    issue.quote
                      ? () => selectByQuote(issue.quote, issue.blockIndex)
                      : undefined
                  }
                  primary={
                    issue.fix && editable
                      ? {
                          label: strings.panels.fix,
                          hint: copy.fix,
                          onPress: () =>
                            dispatch(lateralityActions.FIX({ id: issue.id })),
                        }
                      : undefined
                  }
                  dismiss={{
                    label: strings.panels.dismiss,
                    onPress: () =>
                      dispatch(lateralityActions.DISMISS({ id: issue.id })),
                  }}
                />
              );
            })}
          </section>
        ) : null}
        {suggestions.length ? (
          <section className={styles.group}>
            <h3 className={styles.groupTitle}>{strings.panels.aiGroup}</h3>
            {suggestions.map((suggestion) => (
              <CheckCard
                key={suggestion.id}
                id={`${ASSIST_PREFIX}${suggestion.id}`}
                focused={focused === `${ASSIST_PREFIX}${suggestion.id}`}
                tone={"suggestion"}
                title={suggestion.problem}
                body={`“${suggestion.replacement}”`}
                showLabel={strings.panels.show}
                onShow={() => selectByQuote(suggestion.quote)}
                primary={
                  editable
                    ? {
                        label: strings.panels.apply,
                        onPress: () =>
                          dispatch(
                            assistActions.APPLY_SUGGESTION({
                              id: suggestion.id,
                            }),
                          ),
                      }
                    : undefined
                }
                dismiss={{
                  label: strings.panels.dismiss,
                  onPress: () =>
                    dispatch(
                      assistActions.DISMISS_SUGGESTION({ id: suggestion.id }),
                    ),
                }}
              />
            ))}
          </section>
        ) : null}
      </div>
    </SidePanel>
  );
};

export default ChecksPanel;
