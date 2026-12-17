/**
 * The Checks panel: everything worth a look before signing, grouped — sign checks the server
 * enforces (block Sign), validator warnings, laterality remarks, AI review suggestions. Every item is
 * a card that shows its place in the text when pointed at, with the edit it proposes: Fix (an
 * unambiguous laterality fix) or two choices (keep left, keep right), the sign checks' and warnings'
 * edits (add or fill a section, Generate, write a caption, add text by an image — `proposals.ts`) or
 * Apply (an AI `fix` or `delete`; an AI `remark` has none), and Dismiss. A click on a highlighted phrase in the text opens its card.
 * A legend of the highlight kinds sits at the bottom.
 */
import { useEffect, useRef } from "react";
import { LuCircleCheck } from "react-icons/lu";
import { assistActions } from "@/modules/assist/reducer";
import { formatUiString, useStrings } from "@/modules/i18n";
import type { LateralityIssue } from "@/modules/laterality/analyze";
import { lateralityActions } from "@/modules/laterality/reducer";
import { selectOpenLateralityIssues } from "@/modules/laterality/selectors";
import { resolveLateralityStrings } from "@/modules/laterality/strings";
import {
  CheckCard,
  type CheckCardAction,
} from "@/modules/report/components/checks/card";
import {
  signCheckActions,
  warningActions,
} from "@/modules/report/components/checks/proposals";
import styles from "@/modules/report/components/checks/index.module.scss";
import {
  SIDE_PANEL_ROW,
  SidePanel,
  SidePanelEmpty,
  SidePanelGroup,
  SidePanelPresence,
} from "@/modules/report/components/sidePanel";
import { focusBlock, selectByQuote } from "@/modules/report/editor/bridge";
import { reportActions } from "@/modules/report/reducer";
import {
  selectOpenChecks,
  selectReport,
  selectValidation,
} from "@/modules/report/selectors";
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
 * @returns Its title, body and the copy of each fix by its label key.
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
    fixes: Object.fromEntries(
      Object.entries(rule.fixes ?? {}).map(([key, text]) => [
        key,
        formatUiString(text, params),
      ]),
    ),
  };
};

/**
 * @param props.presence - The report pane's presence of the panel (its slide in and out), or omitted.
 * @returns The Checks panel.
 */
export const ChecksPanel = ({ presence }: { presence?: SidePanelPresence }) => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveReportStrings);
  const lateralityStrings = useStrings(resolveLateralityStrings);
  const validatorStrings = useStrings(resolveValidatorStrings);
  const report = useAppSelector(selectReport);
  const validation = useAppSelector(selectValidation);
  const laterality = useAppSelector(selectOpenLateralityIssues);
  const suggestions = useAppSelector((state) => state.assist.data.suggestions);
  const canGenerate = useAppSelector(
    (state) =>
      !state.assist.ui.unavailable.conclusion &&
      state.assist.requests.conclusion !== "pending",
  );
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
  const { count } = useAppSelector(selectOpenChecks);
  // A lone group carries no heading; the AI suggestions never carry one.
  const shownGroups = [
    errors,
    validation.warnings,
    laterality,
    suggestions,
  ].filter((group) => group.length > 0).length;
  const heading = (title: string) => (shownGroups > 1 ? title : undefined);
  return (
    <SidePanel
      presence={presence}
      onResize={(axis, size) =>
        dispatch(reportActions.SET_PANEL_SIZE({ axis, size }))
      }
      title={strings.panels.checks}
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
      <div ref={body} className={SIDE_PANEL_ROW.list}>
        {count === 0 ? (
          <SidePanelEmpty Icon={LuCircleCheck} tone={"done"}>
            {strings.panels.emptyChecks}
          </SidePanelEmpty>
        ) : null}
        {errors.length ? (
          <SidePanelGroup title={heading(strings.panels.errorsGroup)}>
            {errors.map((error) => (
              <CheckCard
                key={error.code}
                tone={"error"}
                title={error.description}
                actions={
                  editable
                    ? signCheckActions({
                        code: error.code,
                        blockIndex: error.blockIndex,
                        blockCount:
                          (
                            report.data.unsavedDocument ??
                            report.data.savedDocument
                          )?.content?.length ?? 0,
                        clinicalHistory: report.data.clinicalHistory,
                        onGenerate: canGenerate
                          ? () => dispatch(assistActions.CONCLUSION_REQUESTED())
                          : undefined,
                        copy: validatorStrings.proposals,
                      })
                    : undefined
                }
                onReveal={
                  error.blockIndex === null
                    ? undefined
                    : () => focusBlock(error.blockIndex as number)
                }
              />
            ))}
          </SidePanelGroup>
        ) : null}
        {validation.warnings.length ? (
          <SidePanelGroup title={heading(strings.panels.warningsGroup)}>
            {validation.warnings.map((warning) => (
              <CheckCard
                key={warning.id}
                tone={"warning"}
                title={validatorStrings.warnings[warning.code].title}
                body={validatorStrings.warnings[warning.code].body}
                onReveal={() => focusBlock(warning.blockIndex)}
                actions={
                  editable
                    ? warningActions(
                        warning.code,
                        warning.blockIndex,
                        validatorStrings.proposals,
                      )
                    : undefined
                }
              />
            ))}
          </SidePanelGroup>
        ) : null}
        {laterality.length ? (
          <SidePanelGroup title={heading(lateralityStrings.group)}>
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
                  onReveal={
                    issue.quote
                      ? () => selectByQuote(issue.quote, issue.blockIndex)
                      : undefined
                  }
                  actions={
                    editable
                      ? (issue.fixes ?? []).map(
                          (fix, index): CheckCardAction => ({
                            // One clear fix is "Fix" with its edit as the hint; choices name themselves.
                            label:
                              fix.label === "fix"
                                ? strings.panels.fix
                                : (copy.fixes[fix.label] ?? fix.label),
                            hint:
                              fix.label === "fix"
                                ? copy.fixes[fix.label]
                                : undefined,
                            onPress: () =>
                              dispatch(
                                lateralityActions.FIX({ id: issue.id, index }),
                              ),
                          }),
                        )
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
          </SidePanelGroup>
        ) : null}
        {suggestions.length ? (
          <SidePanelGroup>
            {suggestions.map((suggestion) => (
              <CheckCard
                key={suggestion.id}
                id={`${ASSIST_PREFIX}${suggestion.id}`}
                focused={focused === `${ASSIST_PREFIX}${suggestion.id}`}
                tone={"suggestion"}
                title={suggestion.problem}
                body={
                  suggestion.kind === "fix"
                    ? formatUiString(strings.panels.replaceWith, {
                        text: suggestion.replacement,
                      })
                    : suggestion.kind === "delete"
                      ? formatUiString(strings.panels.removeText, {
                          text: suggestion.quote,
                        })
                      : suggestion.replacement
                        ? formatUiString(strings.panels.suggestedWording, {
                            text: suggestion.replacement,
                          })
                        : undefined
                }
                onReveal={() =>
                  selectByQuote(suggestion.quote, suggestion.blockIndex)
                }
                actions={
                  editable && suggestion.kind !== "remark"
                    ? [
                        {
                          label: strings.panels.apply,
                          onPress: () =>
                            dispatch(
                              assistActions.APPLY_SUGGESTION({
                                id: suggestion.id,
                              }),
                            ),
                        },
                      ]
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
          </SidePanelGroup>
        ) : null}
      </div>
    </SidePanel>
  );
};

export default ChecksPanel;
