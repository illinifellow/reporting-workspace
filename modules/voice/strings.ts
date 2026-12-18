/**
 * Voice copy, resolved per locale.
 */
import { defineStrings } from "@/modules/i18n";
import type { VoiceMode } from "@/modules/voice/config";
import type { RecognitionErrorCode } from "@/modules/voice/recognition";
import type { VoiceStepSource, VoiceStepStatus } from "@/modules/voice/types";
import rawStrings from "@/modules/voice/strings.yaml";

/** Voice copy of one locale. */
export interface VoiceStrings {
  modes: Record<VoiceMode, string>;
  session: { general: string };
  composer: {
    idle: string;
    starting: string;
    listening: string;
    hint: string;
    micOn: string;
    micOff: string;
    floating: string;
    modeHint: string;
  };
  statuses: Record<VoiceStepStatus, string>;
  sources: Record<VoiceStepSource, string>;
  show: string;
  hide: string;
  details: {
    target: string;
    arguments: string;
    duration: string;
    source: string;
    result: string;
    resultDone: string;
    written: string;
  };
  question: string;
  /** The question card's heading and hint. */
  questionTitle: string;
  questionHint: string;
  /** The question asked before a command that cannot be taken back runs. */
  confirm: {
    title: string;
    text: string;
    yes: string;
    no: string;
    hint: string;
  };
  /** The row a phrase's finished steps fold into, and its total time. */
  summary: string;
  summaryTime: string;
  /** Words of a refused step's way out. */
  stepActions: { retry: string; reopen: string };
  /** A step's time under a tenth of a second. */
  instant: string;
  plannedIn: string;
  copyDetail: string;
  older: string;
  status: { listening: string };
  /** Step labels by command id, `default` for the rest, `unknown` for a command without copy. */
  labels: Record<string, string> & { default: string; unknown: string };
  /** Words of argument values in step labels (`report` → "report", `voice` → "Voice pane"). */
  words: Record<string, string>;
  /** The row under a phrase nothing was made of. */
  notUnderstood: {
    unclear: string;
    unreachable: string;
    nothingToUndo: string;
    noCase: string;
    manyCases: string;
    try: string;
  };
  /** The "What can I say?" list. */
  help: { title: string; lead: string };
  /** The microphone test's button, by phase. */
  micTest: Record<
    "idle" | "recording" | "playing" | "blocked" | "denied",
    string
  >;
  /** Why listening stopped, by recognition error code. */
  notices: Record<RecognitionErrorCode, string>;
  /** Said when the chosen microphone is missing and the default one is used instead. */
  microphoneFallback: string;
}

/** Resolver of the voice copy. */
export const resolveVoiceStrings = defineStrings<VoiceStrings>(
  rawStrings,
  "modules/voice/strings.yaml",
);
