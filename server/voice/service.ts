/**
 * The voice log: sessions (like chats), utterances and the command steps understood from them.
 *
 * Recognition and planning happen elsewhere; this stores what the client heard and did, through the
 * same offline journal as every other write. Ids are the client's, so a replayed utterance inserts
 * nothing twice. Every row is reachable only through a session of the session user.
 */
import { and, asc, desc, eq, inArray, lt } from "drizzle-orm";
import { ERROR_CODES } from "@/modules/error/codes";
import { SERVER_CONFIG } from "@/server/config";
import { loadOwnedCase } from "@/server/cases/service";
import type { Database } from "@/server/db";
import { voiceSessions, voiceSteps, voiceUtterances } from "@/server/db/schema";
import { ApiError } from "@/server/http/errors";

/** A step as sent by the client. */
export interface StepInput {
  id: string;
  seq: number;
  commandId: string;
  args: unknown;
  label: string;
  source: "fast" | "ai";
  status: "pending" | "running" | "done" | "failed" | "cancelled";
  errorCode?: string | null;
  startedAt?: Date | null;
  finishedAt?: Date | null;
}

/** An utterance with its session and steps, as sent by the client. */
export interface UtteranceInput {
  session: {
    id: string;
    caseId: string | null;
    title: string;
    startedAt: Date;
  };
  utterance: {
    id: string;
    seq: number;
    mode: "dictation" | "command";
    text: string;
    confidence: number | null;
    startedAt: Date;
    endedAt: Date;
  };
  steps: StepInput[];
}

/**
 * Loads a session of the user.
 *
 * @param database - Database or transaction.
 * @param sessionId - Voice session.
 * @param userId - Session user.
 * @returns The session row.
 * @throws ApiError 404 NOT_FOUND for an unknown session or another user's.
 */
const loadOwnedSession = async (
  database: Database,
  sessionId: string,
  userId: string,
) => {
  const [row] = await database
    .select()
    .from(voiceSessions)
    .where(
      and(eq(voiceSessions.id, sessionId), eq(voiceSessions.userId, userId)),
    );
  if (!row)
    throw new ApiError(404, ERROR_CODES.NOT_FOUND, "Unknown voice session");
  return row;
};

/**
 * The user's voice sessions, newest first.
 *
 * @param database - Database.
 * @param userId - Session user.
 * @param caseId - Only this case's sessions, when given.
 * @returns Up to 100 sessions.
 */
export const listVoiceSessions = (
  database: Database,
  userId: string,
  caseId?: string,
) =>
  database
    .select()
    .from(voiceSessions)
    .where(
      and(
        eq(voiceSessions.userId, userId),
        caseId ? eq(voiceSessions.caseId, caseId) : undefined,
      ),
    )
    .orderBy(desc(voiceSessions.startedAt))
    .limit(100);

/**
 * One session with a window of its latest utterances (oldest first) and their steps: the newest
 * ones, or the ones said just before `before` when the reader scrolls back.
 *
 * @param database - Database.
 * @param userId - Session user.
 * @param sessionId - Voice session.
 * @param before - Seq the window ends before (exclusive), or none for the newest window.
 * @param limit - Utterances wanted; capped at `voice.pageSize` (the default).
 * @returns The session, the utterances with `steps`, and `hasMore` (whether older ones remain).
 * @throws ApiError 404 NOT_FOUND.
 */
export const readVoiceSession = async (
  database: Database,
  userId: string,
  sessionId: string,
  before?: number,
  limit?: number,
) => {
  const session = await loadOwnedSession(database, sessionId, userId);
  const size = Math.min(
    limit ?? SERVER_CONFIG.voice.pageSize,
    SERVER_CONFIG.voice.pageSize,
  );
  const rows = await database
    .select()
    .from(voiceUtterances)
    .where(
      and(
        eq(voiceUtterances.sessionId, sessionId),
        before === undefined ? undefined : lt(voiceUtterances.seq, before),
      ),
    )
    .orderBy(desc(voiceUtterances.seq))
    .limit(size + 1);
  const utterances = rows.slice(0, size).reverse();
  const steps = utterances.length
    ? await database
        .select()
        .from(voiceSteps)
        .where(
          inArray(
            voiceSteps.utteranceId,
            utterances.map((row) => row.id),
          ),
        )
        .orderBy(asc(voiceSteps.seq))
    : [];
  return {
    session,
    utterances: utterances.map(({ sessionId: _session, ...utterance }) => ({
      ...utterance,
      steps: steps
        .filter((step) => step.utteranceId === utterance.id)
        .map(({ utteranceId: _utterance, ...step }) => step),
    })),
    hasMore: rows.length > size,
  };
};

/**
 * Stores an utterance with its steps, creating its session when new.
 *
 * @param database - Database.
 * @param userId - Session user.
 * @param input - Session, utterance and steps.
 * @returns Whether the utterance was new (`false` for a replay).
 * @throws ApiError 404 for a session or case of another user (403 CASE_FORBIDDEN for a foreign case),
 *   409 VOICE_UTTERANCE_CONFLICT when the utterance id or seq is taken by another session.
 */
export const storeUtterance = (
  database: Database,
  userId: string,
  input: UtteranceInput,
) =>
  database.transaction(async (transaction) => {
    if (input.session.caseId)
      await loadOwnedCase(transaction, input.session.caseId, userId);
    await transaction
      .insert(voiceSessions)
      .values({ ...input.session, userId, endedAt: input.utterance.endedAt })
      .onConflictDoNothing();
    const session = await loadOwnedSession(
      transaction,
      input.session.id,
      userId,
    );
    if (!session.endedAt || session.endedAt < input.utterance.endedAt)
      await transaction
        .update(voiceSessions)
        .set({ endedAt: input.utterance.endedAt })
        .where(eq(voiceSessions.id, session.id));
    const inserted = await transaction
      .insert(voiceUtterances)
      .values({ ...input.utterance, sessionId: session.id })
      .onConflictDoNothing()
      .returning({ id: voiceUtterances.id });
    if (!inserted.length) {
      const [existing] = await transaction
        .select({ sessionId: voiceUtterances.sessionId })
        .from(voiceUtterances)
        .where(eq(voiceUtterances.id, input.utterance.id));
      if (existing?.sessionId !== session.id)
        throw new ApiError(
          409,
          ERROR_CODES.VOICE_UTTERANCE_CONFLICT,
          "Utterance id or seq already used",
        );
      return { created: false };
    }
    if (input.steps.length)
      await transaction
        .insert(voiceSteps)
        .values(
          input.steps.map((step) => ({
            ...step,
            // A command without arguments arrives as JSON null; the column keeps an empty object.
            args: step.args ?? {},
            utteranceId: input.utterance.id,
          })),
        )
        .onConflictDoNothing();
    return { created: true };
  });

/**
 * Updates the state of a step.
 *
 * @param database - Database.
 * @param userId - Session user.
 * @param stepId - Step.
 * @param patch - New status, error code and times.
 * @returns The step after the update.
 * @throws ApiError 404 NOT_FOUND for an unknown step or another user's.
 */
export const updateStep = async (
  database: Database,
  userId: string,
  stepId: string,
  patch: Partial<
    Pick<StepInput, "status" | "errorCode" | "startedAt" | "finishedAt">
  >,
) => {
  const [owned] = await database
    .select({ id: voiceSteps.id })
    .from(voiceSteps)
    .innerJoin(voiceUtterances, eq(voiceUtterances.id, voiceSteps.utteranceId))
    .innerJoin(voiceSessions, eq(voiceSessions.id, voiceUtterances.sessionId))
    .where(and(eq(voiceSteps.id, stepId), eq(voiceSessions.userId, userId)));
  if (!owned)
    throw new ApiError(404, ERROR_CODES.NOT_FOUND, "Unknown voice step");
  const [step] = await database
    .update(voiceSteps)
    .set(patch)
    .where(eq(voiceSteps.id, stepId))
    .returning();
  const { utteranceId: _utterance, ...rest } = step;
  return rest;
};
