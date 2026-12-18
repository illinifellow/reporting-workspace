/**
 * Shapes of the voice log: sessions, utterances and the steps each utterance became, as the store
 * and the log API (`/api/voice/*`) hold them, and the planner's answer.
 */
import type { VoiceMode } from "@/modules/voice/config";

/** A step's state. */
export type VoiceStepStatus =
  "pending" | "running" | "done" | "failed" | "cancelled";

/** Who understood the step: the fast phrase path, or the language model. */
export type VoiceStepSource = "fast" | "ai";

/** One command an utterance became. */
export interface VoiceStep {
  id: string;
  seq: number;
  commandId: string;
  /** The command's arguments (JSON), `null` when it takes none. */
  args: unknown;
  /** What the step does, in words ("Opening case Jane Doe"). */
  label: string;
  source: VoiceStepSource;
  status: VoiceStepStatus;
  /** Why it failed: the command's reason key (`noCases`), or `null`. */
  errorCode: string | null;
  /** ISO times. */
  startedAt: string | null;
  finishedAt: string | null;
}

/** One finished phrase. */
export interface VoiceUtterance {
  id: string;
  seq: number;
  mode: VoiceMode;
  text: string;
  confidence: number | null;
  /** ISO times. */
  startedAt: string;
  endedAt: string;
  steps: VoiceStep[];
  /**
   * Set in this window when nothing was made of the phrase: why (`unclear`: nobody understood it;
   * `unreachable`: it needed the assistant, which could not be reached; `nothingToUndo`: "undo"
   * found nothing to take back; `noCase` / `manyCases`: a case named by its patient fits none or
   * several listed cases) and phrases close to what was said. Never stored on the server.
   */
  notUnderstood?: { suggestions: string[]; reason: VoiceMissReason };
  /**
   * Set in this window while the phrase is being carried out, so a step that opens another case
   * takes the phrase along into that case's session. Never stored on the server.
   */
  live?: boolean;
}

/** Why nothing was made of a phrase. */
export type VoiceMissReason =
  "unclear" | "unreachable" | "nothingToUndo" | "noCase" | "manyCases";

/** A log session: utterances of one case in one sitting. */
export interface VoiceSession {
  id: string;
  caseId: string | null;
  title: string;
  /** ISO times. */
  startedAt: string;
  endedAt: string | null;
}

/** A step before it runs: what the fast path or the planner proposed. */
export interface PlannedStep {
  commandId: string;
  args?: unknown;
}

/** A question the planner asked instead of guessing. */
export interface VoiceQuestion {
  /** The utterance it answers. */
  utteranceId: string;
  text: string;
  /** The choices, each the steps it stands for. */
  choices: { label: string; steps: PlannedStep[] }[];
  /**
   * Whether it confirms a command that cannot be taken back: yes picks the first choice (the
   * steps), no the second (nothing).
   */
  confirm?: boolean;
}

/** The answer of `POST /api/voice/plan`. */
export interface VoicePlan {
  steps: PlannedStep[];
  /** Words still to be done once the steps ran (they need the state the steps make), or empty. */
  rest: string;
  question: {
    text: string;
    choices: { label: string; steps: PlannedStep[] }[];
  } | null;
}
