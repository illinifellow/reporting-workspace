/**
 * The Checks panel: everything worth a look before signing, grouped — sign checks the server
 * enforces (block Sign), validator warnings, laterality remarks, AI review suggestions. Every item is
 * a card that shows its place in the text when pointed at, with the edit it proposes: Fix (an
 * unambiguous laterality fix) or two choices (keep left, keep right), the sign checks' and warnings'
 * edits (add or fill a section, Generate, write a caption, add text by an image — `proposals.ts`) or
 * Apply (an AI `fix` or `delete`; an AI `remark` has none), and Dismiss. A click on a highlighted
 * phrase in the text opens its card. Each kind of check has its colour: the card's glyph and the
 * check's mark in the text share it, and the mark's line says whether the check has a concrete edit
 * (wavy, tinted) or only points at a place (dotted). A legend at the bottom names the kinds present
 * (glyph in its colour, name) and the kinds of mark in the text right now (read from the editor),
 * each sample drawn as its mark, the line in the muted tone since the colour belongs to the kind. The panel
 * closes by itself once its last check is resolved (`sagas/checksPanel.ts`).
 */
import {
  useEffect,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import type { IconType } from "react-icons";
import {
  LuArrowLeftRight,
  LuBookOpen,
  LuCircleCheck,
  LuEraser,
  LuFilePlus,
  LuImage,
  LuMessageSquare,
  LuPenLine,
  LuSpellCheck,
  LuSplit,
} from "react-icons/lu";
import { assistActions } from "@/modules/assist/reducer";
import { useStrings } from "@/modules/i18n";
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
import { CHECK_ID_PREFIX } from "@/modules/report/checkIds";
import {
  CHECK_KINDS_CONFIG,
  type CheckKind,
  colorOfKind,
  sectionOf,
  splitPlace,
  suggestionKindOf,
} from "@/modules/report/checkKinds";
import {
  focusBlock,
  highlightKindsShown,
  selectByQuote,
  subscribeHighlightKinds,
} from "@/modules/report/editor/bridge";
import { lateralityCopy } from "@/modules/report/explain";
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

/** The glyph of each kind of check. */
const KIND_ICONS: Record<CheckKind, IconType> = {
  typo: LuSpellCheck,
  stray: LuEraser,
  wording: LuPenLine,
  remark: LuMessageSquare,
  side: LuArrowLeftRight,
  contradiction: LuSplit,
  terminology: LuBookOpen,
  missing: LuFilePlus,
  image: LuImage,
};

/** The copy key of each kind's label. */
const kindKey = (kind: CheckKind) =>
  `kind${kind.charAt(0).toUpperCase()}${kind.slice(1)}`;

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
  const document = report.data.unsavedDocument ?? report.data.savedDocument;
  // A section a check points into names its place; a missing section has none.
  const placeOf = (blockIndex: number | null | undefined) =>
    blockIndex === null || blockIndex === undefined
      ? null
      : sectionOf(document, blockIndex);
  // A lone group carries no heading; the AI suggestions never carry one.
  const shownGroups = [
    errors,
    validation.warnings,
    laterality,
    suggestions,
  ].filter((group) => group.length > 0).length;
  const heading = (title: string) => (shownGroups > 1 ? title : undefined);
  // The kind of each AI suggestion, read once for its card and the legend.
  const suggestionKinds = suggestions.map((suggestion) => {
    const { where, text } = splitPlace(suggestion.problem);
    return { where, text, kind: suggestionKindOf(suggestion.kind, text) };
  });
  // The kinds present, in the order of the cards, each once.
  const kinds = [
    ...new Set<CheckKind>([
      ...(errors.length ? [CHECK_KINDS_CONFIG.signCheck] : []),
      ...(validation.warnings.length ? [CHECK_KINDS_CONFIG.warning] : []),
      ...(laterality.length ? [CHECK_KINDS_CONFIG.laterality] : []),
      ...suggestionKinds.map(({ kind }) => kind),
    ]),
  ];
  // The kinds of mark in the text right now: the legend names only those.
  const marks = useSyncExternalStore(
    subscribeHighlightKinds,
    highlightKindsShown,
    () => "",
  ).split(" ");
  const markSamples = (
    [
      ["added", styles.legendAdded, strings.panels.legendAdded],
      ["fixable", styles.legendFixable, strings.panels.legendFixable],
      ["warning", styles.legendWarning, strings.panels.legendWarning],
    ] as const
  ).filter(([mark]) => marks.includes(mark));
  return (
    <SidePanel
      presence={presence}
      onResize={(axis, size) =>
        dispatch(reportActions.SET_PANEL_SIZE({ axis, size }))
      }
      title={strings.panels.checks}
      closeLabel={strings.panels.close}
      onClose={() => dispatch(reportActions.SET_PANEL(null))}
      footerTitle={strings.panels.legendHeading}
      footer={
        kinds.length || markSamples.length ? (
          <div
            className={styles.legend}
            aria-label={strings.panels.legendTitle}
          >
            {kinds.length ? (
              <p className={styles.legendLine}>
                {kinds.map((kind) => {
                  const Icon = KIND_ICONS[kind];
                  return (
                    <span
                      key={kind}
                      className={styles.legendKind}
                      style={
                        {
                          "--legendKindColor": colorOfKind(kind),
                        } as CSSProperties
                      }
                    >
                      <Icon
                        className={styles.legendKindIcon}
                        aria-hidden={"true"}
                      />
                      {strings.panels[kindKey(kind)]}
                    </span>
                  );
                })}
              </p>
            ) : null}
            {markSamples.length ? (
              <p className={styles.legendLine}>
                {markSamples.map(([mark, className, label]) => (
                  <span key={mark} className={className}>
                    {label}
                  </span>
                ))}
              </p>
            ) : null}
          </div>
        ) : null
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
                Icon={KIND_ICONS[CHECK_KINDS_CONFIG.signCheck]}
                iconColor={colorOfKind(CHECK_KINDS_CONFIG.signCheck)}
                label={error.description}
                actions={
                  editable
                    ? signCheckActions({
                        code: error.code,
                        blockIndex: error.blockIndex,
                        blockCount: document?.content?.length ?? 0,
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
                Icon={KIND_ICONS[CHECK_KINDS_CONFIG.warning]}
                iconColor={colorOfKind(CHECK_KINDS_CONFIG.warning)}
                where={placeOf(warning.blockIndex)}
                label={validatorStrings.warnings[warning.code].title}
                body={validatorStrings.warnings[warning.code].body}
                onReveal={() => focusBlock(warning.blockIndex)}
                choices={warning.code === "imageWithoutText"}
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
              const fixes = issue.fixes ?? [];
              // One clear fix shows its edit; two choices leave it to the reader.
              const change =
                fixes.length === 1
                  ? { removed: fixes[0].quote, added: fixes[0].replacement }
                  : null;
              return (
                <CheckCard
                  key={issue.id}
                  id={`${CHECK_ID_PREFIX.laterality}${issue.id}`}
                  focused={
                    focused === `${CHECK_ID_PREFIX.laterality}${issue.id}`
                  }
                  tone={issue.severity === "info" ? "info" : "warning"}
                  Icon={KIND_ICONS[CHECK_KINDS_CONFIG.laterality]}
                  iconColor={colorOfKind(CHECK_KINDS_CONFIG.laterality)}
                  where={placeOf(issue.blockIndex)}
                  label={copy.title}
                  change={change}
                  choices={fixes.length === 2}
                  body={copy.body}
                  onReveal={
                    issue.quote
                      ? () => selectByQuote(issue.quote, issue.blockIndex)
                      : undefined
                  }
                  actions={
                    editable
                      ? fixes.map((fix, index): CheckCardAction => ({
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
                        }))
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
            {suggestions.map((suggestion, index) => {
              const { where, text, kind } = suggestionKinds[index];
              return (
                <CheckCard
                  key={suggestion.id}
                  id={`${CHECK_ID_PREFIX.assist}${suggestion.id}`}
                  focused={
                    focused === `${CHECK_ID_PREFIX.assist}${suggestion.id}`
                  }
                  tone={"suggestion"}
                  Icon={KIND_ICONS[kind]}
                  iconColor={colorOfKind(kind)}
                  where={where}
                  label={strings.panels[kindKey(kind)]}
                  change={
                    suggestion.kind === "fix"
                      ? {
                          removed: suggestion.quote,
                          added: suggestion.replacement,
                        }
                      : suggestion.kind === "delete"
                        ? { removed: suggestion.quote }
                        : null
                  }
                  wording={
                    suggestion.kind === "remark"
                      ? suggestion.replacement || undefined
                      : undefined
                  }
                  body={text}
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
              );
            })}
          </SidePanelGroup>
        ) : null}
      </div>
    </SidePanel>
  );
};

export default ChecksPanel;
