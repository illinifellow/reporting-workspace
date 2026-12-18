/**
 * What the voice surfaces draw, read from the store: the composer's props (shared by the Voice pane
 * and the floating transcript) and the log's entries.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { COMMANDS, findCommand } from "@/modules/command/catalog";
import { selectCommandContext } from "@/modules/command/selectors";
import { formatDateTime } from "@/modules/datetime";
import { formatUiString, useStrings } from "@/modules/i18n";
import { isMacHost } from "@/modules/platform";
import { pulseSurface } from "@/modules/surface";
import { chordKeys } from "@/modules/shortcuts/chord";
import { SHORTCUTS_CONFIG } from "@/modules/shortcuts/config";
import { selectBinding } from "@/modules/shortcuts/selectors";
import { useListenPress } from "@/modules/workstation/useListenPress";
import { selectListening } from "@/modules/workstation/selectors";
import { meter } from "@/modules/voice/audio/meter";
import { audioContextProvider } from "@/modules/voice/audio/context";
import type {
  ComposerProps,
  ComposerState,
} from "@/modules/voice/components/composer";
import type { VoiceChainProps } from "@/modules/voice/components/chain";
import type { HelpGroup } from "@/modules/voice/components/help";
import { VOICE_CONFIG } from "@/modules/voice/config";
import type { LogEntry } from "@/modules/voice/components/log";
import { examplePhrase, phrasesOf } from "@/modules/voice/matcher";
import { voiceActions } from "@/modules/voice/reducer";
import { failureText } from "@/modules/voice/sagas/understand";
import {
  selectExpandedSteps,
  selectVoiceListen,
  selectVoiceMode,
  selectVoicePartial,
  selectVoicePlanning,
  selectVoiceUtterances,
} from "@/modules/voice/selectors";
import { commandActions } from "@/modules/command/reducer";
import { resolveCommandStrings } from "@/modules/command/strings";
import { resolveStatusStrings } from "@/modules/status/strings";
import {
  resolveVoiceStrings,
  type VoiceStrings,
} from "@/modules/voice/strings";
import type { VoiceStep, VoiceUtterance } from "@/modules/voice/types";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/**
 * A step's duration in seconds, one decimal.
 *
 * @param step - The step.
 * @returns "0.3 s", or `null` before it finished.
 */
const durationOf = (step: VoiceStep, instant: string): string | null => {
  if (!step.startedAt || !step.finishedAt) return null;
  const ms = Date.parse(step.finishedAt) - Date.parse(step.startedAt);
  return ms < INSTANT_MS ? instant : `${(ms / 1000).toFixed(1)} s`;
};

/** Below this many milliseconds a time reads as "under a tenth of a second". */
const INSTANT_MS = 100;

/**
 * A step's time as the log shows it: for a step the assistant planned, from the end of the phrase
 * to the plan's answer (the planner's steps start as soon as it answers); for a fast-path step, how
 * long it ran.
 *
 * @param step - The step.
 * @param utterance - Its phrase.
 * @param instant - Words of a time under a tenth of a second.
 * @returns "1.4 s", the instant words, or `null` while unknown.
 */
const timeOf = (
  step: VoiceStep,
  utterance: VoiceUtterance,
  instant: string,
): string | null => {
  const planned =
    step.source === "ai"
      ? Math.min(
          ...utterance.steps
            .filter((candidate) => candidate.source === "ai")
            .map((candidate) => Date.parse(candidate.startedAt ?? "")),
        )
      : NaN;
  const [from, to] =
    step.source === "ai"
      ? [Date.parse(utterance.endedAt), planned]
      : [Date.parse(step.startedAt ?? ""), Date.parse(step.finishedAt ?? "")];
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  const ms = Math.max(0, to - from);
  return ms < INSTANT_MS ? instant : `${(ms / 1000).toFixed(1)} s`;
};

/** Reasons a refused step may succeed on a second try. */
const RETRYABLE = new Set(VOICE_CONFIG.executor.retryable);

/** The reason a step is refused on a signed report; its way out is Reopen. */
const SIGNED_REASON = "reportSigned";

/** Command id of Reopen. */
const REOPEN_COMMAND_ID = "report.reopen";

/**
 * The way out of a refused step, and its reason in plain words.
 *
 * @param step - The step.
 * @param reopenBlock - Why Reopen is unavailable now, `null` when it is available.
 * @param strings - Voice copy.
 * @returns The button's words (`null` without one) and the reason line.
 */
const wayOutOf = (
  step: VoiceStep,
  reopenBlock: string | null,
  strings: VoiceStrings,
): { action: string | null; reason: string | null } => {
  if (step.status !== "failed" || !step.errorCode)
    return { action: null, reason: null };
  const reason = failureText(step.errorCode) ?? step.errorCode;
  if (step.errorCode === SIGNED_REASON)
    return reopenBlock
      ? {
          action: null,
          reason: `${reason} ${failureText(reopenBlock) ?? ""}`.trim(),
        }
      : { action: strings.stepActions.reopen, reason };
  return {
    action: RETRYABLE.has(step.errorCode) ? strings.stepActions.retry : null,
    reason,
  };
};

/**
 * The row a phrase's steps fold into once every one ran.
 *
 * @param steps - The phrase's steps.
 * @param expanded - Whether the reader unfolded them.
 * @param strings - Voice copy.
 * @returns "6 steps done" with the total time, or `null` for one step or while a step is not done.
 */
const summaryOf = (
  steps: readonly VoiceStep[],
  expanded: boolean,
  strings: VoiceStrings,
): LogEntry["summary"] => {
  if (steps.length < 2 || steps.some((step) => step.status !== "done"))
    return null;
  const start = Math.min(
    ...steps.map((step) => Date.parse(step.startedAt ?? "")),
  );
  const end = Math.max(
    ...steps.map((step) => Date.parse(step.finishedAt ?? "")),
  );
  return {
    label: formatUiString(strings.summary, { count: steps.length }),
    facts: Number.isFinite(end - start)
      ? [
          formatUiString(strings.summaryTime, {
            seconds: ((end - start) / 1000).toFixed(1),
          }),
        ]
      : [],
    expanded,
  };
};

/** Reads the push-to-talk chord's binding. */
const selectListenBinding = selectBinding("voice.listen");

/**
 * @returns The composer's props: the live phrase or the prompt, the mode, the microphone, and the
 *   push-to-talk hint naming the chord bound to `voice.listen` (the leader key, held, when none is).
 */
export const useComposerProps = (): ComposerProps => {
  const strings = useStrings(resolveVoiceStrings);
  const listening = useAppSelector(selectListening);
  const listen = useAppSelector(selectVoiceListen);
  const partial = useAppSelector(selectVoicePartial);
  const mode = useAppSelector(selectVoiceMode);
  const press = useListenPress(listening);
  const dispatch = useAppDispatch();
  const subscribeMeter = useCallback(meter.subscribe, []);
  const prompt = !partial;
  const listenChord = useAppSelector(selectListenBinding)?.chord;
  // The server cannot know the reader's system: the first render names the keys as off macOS on
  // both sides, and the macOS glyphs follow once mounted, so hydration sees the same text.
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(isMacHost()), []);
  const talkKey = {
    key: listenChord
      ? chordKeys(listenChord, mac).join(mac ? "" : "+")
      : SHORTCUTS_CONFIG.leader.label,
  };
  return {
    text:
      partial ||
      (listen === "starting"
        ? strings.composer.starting
        : listen === "listening"
          ? strings.composer.listening
          : formatUiString(strings.composer.idle, talkKey)),
    prompt,
    mode: {
      options: Object.fromEntries(
        Object.entries(strings.modes).map(([key, label]) => [key, { label }]),
      ),
      value: mode,
      hint: strings.composer.modeHint,
      onChange: (next) =>
        dispatch(
          commandActions.INVOKE({
            id: `voice.mode.${next}`,
            source: "pointer",
          }),
        ),
    },
    hint: formatUiString(strings.composer.hint, talkKey),
    listening: listen === "listening",
    micLabel: listening ? strings.composer.micOn : strings.composer.micOff,
    micHandlers: {
      ...press,
      onPointerDown: (event) => {
        // The audio context starts on the press itself, so the browser lets it run.
        audioContextProvider.primeOnGesture();
        press.onPointerDown(event);
      },
    },
    subscribeMeter,
    cue: useVoiceCue(),
    state: useLiveStateLine(),
  };
};

/**
 * The live state of the newest phrase that no step row shows yet, as the composer shows it under
 * the heard words: working out what was said (the status bar's own words) before any step
 * arrived, or why nothing was made of the phrase with the closest phrases to try. Steps show as
 * their own rows, never here.
 *
 * @returns The line and its tone, or `null` when the step rows (or nothing) carry the state.
 */
export const useLiveStateLine = (): ComposerState | null => {
  const planning = usePlanningLine();
  const last = useLogEntries().at(-1);
  if (last?.steps.length) return null;
  if (planning) return { text: planning, tone: "running" };
  if (!last?.notUnderstood) return null;
  const { title, tryLabel, suggestions } = last.notUnderstood;
  return {
    text: suggestions.length
      ? `${title} ${tryLabel} ${suggestions.join(" · ")}`
      : title,
    tone: "failed",
  };
};

/**
 * Whether the danger cue shows: for `cueMs` after the newest phrase came to nothing or one of its
 * steps was refused.
 *
 * @returns True while the cue shows.
 */
export const useVoiceCue = (): boolean => {
  const utterances = useAppSelector(selectVoiceUtterances);
  const last = utterances.at(-1);
  const failed =
    last?.steps.filter((step) => step.status === "failed").length ?? 0;
  const signature =
    last && (failed || last.notUnderstood) ? `${last.id}:${failed}` : null;
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    if (!signature) return;
    setShown(signature);
    const timer = window.setTimeout(() => setShown(null), VOICE_CONFIG.cueMs);
    return () => window.clearTimeout(timer);
  }, [signature]);
  return shown !== null && shown === signature;
};

/**
 * Whether the newest phrase finished well and its words and steps may leave the floating box: every
 * step done, nothing refused or missed, `clearMs` after the last step finished. A failure stays
 * until the next phrase.
 *
 * @returns True once the newest phrase settled well.
 */
export const useVoiceSettled = (): boolean => {
  const last = useAppSelector(selectVoiceUtterances).at(-1);
  const planning = useAppSelector(selectVoicePlanning);
  const finished =
    !planning &&
    !last?.notUnderstood &&
    Boolean(last?.steps.length) &&
    last!.steps.every((step) => step.status === "done")
      ? last!.id
      : null;
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    if (!finished) return;
    const timer = window.setTimeout(
      () => setSettled(finished),
      VOICE_CONFIG.clearMs,
    );
    return () => window.clearTimeout(timer);
  }, [finished]);
  return finished !== null && settled === finished;
};

/**
 * @returns The newest phrase and its chain of steps for the floating box, `null` without one.
 */
export const useCurrentChain = (): {
  text: string;
  props: Omit<VoiceChainProps, "onAction">;
} | null => {
  const entries = useLogEntries();
  const busy = usePlanningLine();
  const last = entries.at(-1);
  if (!last) return null;
  return {
    text: last.text,
    props: {
      label: last.text,
      steps: last.steps,
      busy,
      missed: last.notUnderstood,
    },
  };
};

/**
 * @returns The words of the status bar's activity while the planner works on a phrase (the same
 *   state and the same words), `null` otherwise.
 */
export const usePlanningLine = (): string | null => {
  const planning = useAppSelector(selectVoicePlanning);
  const statusStrings = useStrings(resolveStatusStrings);
  return planning ? statusStrings.activities.understandingVoice : null;
};

/**
 * @returns The log's entries, in the order said.
 */
export const useLogEntries = (): LogEntry[] => {
  const strings = useStrings(resolveVoiceStrings);
  const commandStrings = useStrings(resolveCommandStrings);
  const utterances = useAppSelector(selectVoiceUtterances);
  const expanded = useAppSelector(selectExpandedSteps);
  const reopenBlock =
    useAppSelector(selectCommandContext).reportActionBlocks.reopen ?? null;
  return useMemo(
    () =>
      utterances.map((utterance) => ({
        id: utterance.id,
        text: utterance.text,
        meta: [
          strings.modes[utterance.mode],
          formatDateTime(utterance.endedAt, "clock"),
        ],
        summary: summaryOf(
          utterance.steps,
          expanded.includes(utterance.id),
          strings,
        ),
        notUnderstood: utterance.notUnderstood
          ? {
              title: strings.notUnderstood[utterance.notUnderstood.reason],
              tryLabel: strings.notUnderstood.try,
              suggestions: utterance.notUnderstood.suggestions,
            }
          : null,
        steps: utterance.steps.map((step) => {
          const duration = durationOf(step, strings.instant);
          const time = timeOf(step, utterance, strings.instant);
          const wayOut = wayOutOf(step, reopenBlock, strings);
          const args = step.args as Record<string, unknown> | null;
          const written =
            typeof args?.text === "string"
              ? [{ label: strings.details.written, value: args.text }]
              : [];
          return {
            id: step.id,
            label: step.label,
            state: step.status,
            stateLabel: strings.statuses[step.status],
            Icon: findCommand(step.commandId)?.icon,
            facts: [
              strings.sources[step.source],
              ...(time
                ? [
                    step.source === "ai"
                      ? formatUiString(strings.plannedIn, { time })
                      : time,
                  ]
                : []),
            ],
            expanded: expanded.includes(step.id),
            reason: wayOut.reason,
            action: wayOut.action,
            details: [
              ...written,
              {
                label: strings.details.target,
                value:
                  commandStrings.titles[step.commandId] ??
                  strings.labels.unknown,
              },
              ...(args && !written.length && Object.keys(args).length
                ? [
                    {
                      label: strings.details.arguments,
                      value: JSON.stringify(args, null, 2),
                      mono: true,
                    },
                  ]
                : []),
              ...(duration
                ? [
                    {
                      label: strings.details.duration,
                      value: duration,
                      mono: true,
                    },
                  ]
                : []),
              {
                label: strings.details.source,
                value: strings.sources[step.source],
              },
              {
                label: strings.details.result,
                value: step.errorCode
                  ? failureText(step.errorCode)
                  : step.status === "done"
                    ? strings.details.resultDone
                    : strings.statuses[step.status],
              },
            ],
          };
        }),
      })),
    [utterances, expanded, strings, commandStrings, reopenBlock],
  );
};

/**
 * @returns The log's handlers: unfold a step (and pulse where it acted), answer the question.
 */
export const useLogHandlers = () => {
  const dispatch = useAppDispatch();
  const utterances = useAppSelector(selectVoiceUtterances);
  const expanded = useAppSelector(selectExpandedSteps);
  const context = useAppSelector(selectCommandContext);
  return {
    onToggle: (stepId: string) => {
      dispatch(voiceActions.TOGGLE_STEP(stepId));
      if (expanded.includes(stepId)) return;
      const step = utterances
        .flatMap((utterance) => utterance.steps)
        .find((candidate) => candidate.id === stepId);
      const surface = step
        ? findCommand(step.commandId)?.surface?.(step.args, context)
        : null;
      if (surface) pulseSurface(surface);
    },
    onAnswer: (choice: number) => dispatch(voiceActions.ANSWERED({ choice })),
    onAction: (stepId: string) => {
      const utterance = utterances.find((candidate) =>
        candidate.steps.some((step) => step.id === stepId),
      );
      const step = utterance?.steps.find(
        (candidate) => candidate.id === stepId,
      );
      if (!utterance || step?.status !== "failed") return;
      dispatch(
        step.errorCode === SIGNED_REASON
          ? commandActions.INVOKE({ id: REOPEN_COMMAND_ID, source: "pointer" })
          : voiceActions.STEP_RETRIED({ utteranceId: utterance.id, stepId }),
      );
    },
  };
};

/** Ways to say a command the list shows. */
const HELP_EXAMPLES = 3;

/**
 * @returns The "What can I say?" list: every command voice understands for this user, with ways
 *   to say it from the grammar, grouped by area in palette order.
 */
export const useHelpGroups = (): HelpGroup[] => {
  const commandStrings = useStrings(resolveCommandStrings);
  const context = useAppSelector(selectCommandContext);
  const guard = context.guard;
  return useMemo(() => {
    const groups = new Map<string, HelpGroup>();
    for (const command of COMMANDS) {
      const examples = phrasesOf(command.id)
        .slice(0, HELP_EXAMPLES)
        .map(examplePhrase);
      const title = commandStrings.titles[command.id];
      if (!examples.length || !title) continue;
      if (command.guard && !guard(command.guard)) continue;
      const group = groups.get(command.area) ?? {
        id: command.area,
        title: commandStrings.areas[command.area] ?? command.area,
        items: [],
      };
      group.items.push({ id: command.id, title, examples });
      groups.set(command.area, group);
    }
    return [...groups.values()];
  }, [commandStrings, guard]);
};
