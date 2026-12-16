/**
 * The demo snapshot: writing `seed_*` and copying it into the working tables.
 *
 * The initial demo state lives in the database itself (`seed_*`), filled once by a loader (phantom
 * generator locally and in tests; the private snapshot on the stand). `restoreWorkingFromSeed` puts
 * the working tables back to that state in one transaction: report versions, key image rows, voice
 * logs, reading intervals and idempotency keys go; patients, studies, cases, priors, prefilled
 * versions and level maps come back from `seed_*`, cases assigned to the single user. Users,
 * sessions, user state and statistics are left alone (the demo reset handles those it needs).
 */
import { eq, sql } from "drizzle-orm";
import { ensureDefaultUser } from "@/server/auth/session";
import { SERVER_CONFIG } from "@/server/config";
import type { Database } from "@/server/db";
import {
  caseReads,
  casePriors,
  cases,
  idempotencyKeys,
  keyImages,
  meta,
  patients,
  rateLimits,
  readingIntervals,
  reportVersions,
  seedCasePriors,
  seedCases,
  seedPatients,
  seedReportVersions,
  seedSeriesLevelMaps,
  seedStudies,
  seriesLevelMaps,
  studies,
  userDailyStats,
  voiceSessions,
} from "@/server/db/schema";
import type { SeedSnapshot } from "@/server/demo/phantom";
import { SIGN_REFUSED_CLASS, userTimezone } from "@/server/stats/facts";
import { writeDemoHistory } from "@/server/stats/history";

/**
 * Replaces the `seed_*` tables with a snapshot.
 *
 * @param database - Database.
 * @param snapshot - Rows to store.
 */
export const writeSeedSnapshot = async (
  database: Database,
  snapshot: SeedSnapshot,
): Promise<void> => {
  await database.transaction(async (transaction) => {
    for (const table of [
      seedReportVersions,
      seedCasePriors,
      seedCases,
      seedStudies,
      seedPatients,
      seedSeriesLevelMaps,
    ])
      await transaction.delete(table);
    if (snapshot.patients.length)
      await transaction.insert(seedPatients).values(snapshot.patients);
    if (snapshot.studies.length)
      await transaction.insert(seedStudies).values(snapshot.studies);
    if (snapshot.cases.length)
      await transaction.insert(seedCases).values(snapshot.cases);
    if (snapshot.casePriors.length)
      await transaction.insert(seedCasePriors).values(snapshot.casePriors);
    if (snapshot.reportVersions.length)
      await transaction
        .insert(seedReportVersions)
        .values(snapshot.reportVersions);
    if (snapshot.seriesLevelMaps.length)
      await transaction
        .insert(seedSeriesLevelMaps)
        .values(snapshot.seriesLevelMaps);
    await transaction
      .update(meta)
      .set({ seedVersion: snapshot.version, updatedAt: new Date() });
  });
};

/**
 * Puts the working clinical and report tables back to the `seed_*` state and regenerates the
 * statistics: work data (versions beyond the seed, key image rows, voice log, reading intervals,
 * read facts, roll-ups, idempotency keys, refused-sign counters) is deleted, the clinical and report
 * rows are copied from `seed_*` (each case arriving before `now` by a time fixed by its id, within
 * `demo.arrivalSpreadMinutes`), and the demo history is written again ending yesterday.
 *
 * @param database - Database or an enclosing transaction.
 * @param now - Moment the history is anchored to (default: the current time).
 */
export const restoreWorkingFromSeed = async (
  database: Database,
  now: Date = new Date(),
): Promise<void> => {
  const userId = await ensureDefaultUser(database);
  await database.transaction(async (transaction) => {
    await transaction
      .delete(rateLimits)
      .where(eq(rateLimits.routeClass, SIGN_REFUSED_CLASS));
    for (const table of [
      caseReads,
      userDailyStats,
      idempotencyKeys,
      voiceSessions,
      readingIntervals,
      keyImages,
      reportVersions,
      casePriors,
      cases,
      studies,
      patients,
      seriesLevelMaps,
    ])
      await transaction.delete(table);
    await transaction.execute(
      sql`INSERT INTO ${patients} SELECT * FROM ${seedPatients}`,
    );
    await transaction.execute(
      sql`INSERT INTO ${studies} (id, study_instance_uid, patient_id, accession, study_date, region, modality, description, series_count, instance_count)
          SELECT id, study_instance_uid, patient_id, accession, study_date, region, modality, description, series_count, instance_count FROM ${seedStudies}`,
    );
    await transaction.execute(
      sql`INSERT INTO ${cases} (id, target_study_id, assignee_id, status, latest_seq, hold_until, signed_at, is_historical, created_at, updated_at)
          SELECT id, target_study_id, ${userId}, status, latest_seq, hold_until, signed_at, is_historical,
            ${now}::timestamptz - make_interval(mins => abs(hashtext(id::text) % ${SERVER_CONFIG.demo.arrivalSpreadMinutes})),
            now() FROM ${seedCases}`,
    );
    await transaction.execute(
      sql`INSERT INTO ${casePriors} (case_id, study_id, position) SELECT case_id, study_id, position FROM ${seedCasePriors}`,
    );
    await transaction.execute(
      sql`INSERT INTO ${reportVersions} (id, case_id, seq, kind, stats, document, plain_text, document_hash, author_id, created_at)
          SELECT id, case_id, seq, kind, stats, document, plain_text, document_hash, author_id, created_at FROM ${seedReportVersions}`,
    );
    await transaction.execute(
      sql`INSERT INTO ${seriesLevelMaps} (id, study_instance_uid, series_instance_uid, labels)
          SELECT id, study_instance_uid, series_instance_uid, labels FROM ${seedSeriesLevelMaps}`,
    );
    await writeDemoHistory(
      transaction,
      userId,
      now,
      await userTimezone(transaction, userId),
    );
  });
};
