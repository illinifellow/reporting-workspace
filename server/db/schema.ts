/**
 * Database schema of the Reporting Workspace (Drizzle, Postgres).
 *
 * One source for the tables, the TypeScript row types and the generated SQL migrations
 * (`server/db/migrations`, `yarn db:generate`). No database functions or triggers: every rule lives in
 * the server code. Tables:
 * - identity: `organizations`, `users`, `sessions`, `user_state`;
 * - clinical data: `patients`, `studies`, `cases`, `case_priors`, `series_level_maps`;
 * - reports: `report_versions` (append-only), `key_images`;
 * - voice: `voice_sessions`, `voice_utterances`, `voice_steps`;
 * - statistics: `reading_intervals`, `case_reads`, `user_daily_stats`;
 * - infrastructure: `rate_limits`, `idempotency_keys`, `meta`;
 * - `seed_*`: the initial demo state, column-for-column copies of the clinical and report tables,
 *   filled by a loader outside migrations and copied back by the demo reset.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { CASE_ID_LENGTH } from "@/modules/case/id";

/** Timestamp with time zone, as a `Date`. */
const timestampColumn = (name: string) =>
  timestamp(name, { withTimezone: true, mode: "date" });

/** Role of a session: decided by the password used to sign in. */
export const sessionRole = pgEnum("session_role", [
  "radiologist",
  "tester",
  "admin",
]);

/** Case lifecycle: unread → draft → on_hold → signed. */
export const caseStatus = pgEnum("case_status", [
  "unread",
  "draft",
  "on_hold",
  "signed",
]);

/** What produced a report version. */
export const reportVersionKind = pgEnum("report_version_kind", [
  "prefill",
  "edit",
  "restore",
  "conflict",
  "conclusion",
  "signed",
  "reopened",
]);

/** Spine region of a study. */
export const studyRegion = pgEnum("study_region", ["cervical", "lumbar"]);

/** Voice utterance mode. */
export const voiceMode = pgEnum("voice_mode", ["dictation", "command"]);

/** Where a voice step was understood. */
export const voiceStepSource = pgEnum("voice_step_source", ["fast", "ai"]);

/** Execution state of a voice step. */
export const voiceStepStatus = pgEnum("voice_step_status", [
  "pending",
  "running",
  "done",
  "failed",
  "cancelled",
]);

/**
 * The organization users belong to, printed on report PDFs. Only the boot seed writes it
 * (`server/organizations/seed.ts`); no route changes it.
 */
export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  address: text("address").notNull(),
  email: text("email").notNull(),
  /** Storage key of the logo (`organization-logos/<id>.png`); `null`: no logo. */
  logoKey: text("logo_key"),
  /** Public URL of the logo (`/api/organizations/<id>/logo`); `null`: no logo. */
  logoUrl: text("logo_url"),
  createdAt: timestampColumn("created_at").notNull().defaultNow(),
  updatedAt: timestampColumn("updated_at").notNull().defaultNow(),
});

/** The radiologist profile. No password hash: passwords live in environment variables only. */
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  displayName: text("display_name").notNull(),
  handle: text("handle").notNull().unique(),
  /**
   * Professional title signed after the name on reports ("MD", "MD, PhD"). `null`: never set, so the
   * boot seed may fill it from the config; `""`: cleared by the user, kept empty.
   */
  title: text("title"),
  /**
   * The user's organization. Set only by the boot seed, which puts every user without one into the
   * seeded organization; nullable in the table so the column can be added to a database that
   * already holds users.
   */
  organizationId: uuid("organization_id").references(() => organizations.id),
  avatarSeed: text("avatar_seed").notNull(),
  /** The person every sign-in opens as while set; the sign-in card shows them before the password. */
  isDefault: boolean("is_default").notNull().default(false),
  /** Latest IANA time zone reported by the browser. */
  timezone: text("timezone"),
  createdAt: timestampColumn("created_at").notNull().defaultNow(),
  updatedAt: timestampColumn("updated_at").notNull().defaultNow(),
});

/** Sign-in sessions; the token itself is never stored, only its SHA-256. */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: sessionRole("role").notNull(),
    tokenHash: text("token_hash").notNull(),
    createdAt: timestampColumn("created_at").notNull().defaultNow(),
    lastSeenAt: timestampColumn("last_seen_at").notNull().defaultNow(),
    idleExpiresAt: timestampColumn("idle_expires_at").notNull(),
    absoluteExpiresAt: timestampColumn("absolute_expires_at").notNull(),
    revokedAt: timestampColumn("revoked_at"),
    userAgent: text("user_agent"),
    ipHash: text("ip_hash"),
  },
  (table) => [
    uniqueIndex("sessions_token_hash_idx").on(table.tokenHash),
    index("sessions_user_idx").on(table.userId),
  ],
);

/** Per-user key/value state mirrored from the browser (settings, layouts, history). */
export const userState = pgTable(
  "user_state",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: jsonb("value").notNull(),
    revision: integer("revision").notNull().default(1),
    updatedAt: timestampColumn("updated_at").notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.key] })],
);

/** Columns of a patient (shared by `patients` and `seed_patients`). */
const patientColumns = () => ({
  id: uuid("id").primaryKey(),
  displayName: text("display_name").notNull(),
  sex: text("sex").notNull(),
  birthDate: date("birth_date", { mode: "string" }).notNull(),
  ageYears: smallint("age_years").notNull(),
  weightKg: real("weight_kg").notNull(),
  clinicalHistory: text("clinical_history").notNull(),
});

/** Columns of a study (shared by `studies` and `seed_studies`). */
const studyColumns = () => ({
  id: uuid("id").primaryKey(),
  studyInstanceUid: text("study_instance_uid").notNull(),
  patientId: uuid("patient_id").notNull(),
  accession: text("accession").notNull(),
  studyDate: date("study_date", { mode: "string" }).notNull(),
  region: studyRegion("region").notNull(),
  modality: text("modality").notNull(),
  description: text("description").notNull(),
  seriesCount: integer("series_count").notNull(),
  instanceCount: integer("instance_count").notNull(),
});

/**
 * A column holding a case id (`modules/case/id`): fixed-width text of the configured length.
 *
 * @param name - Column name.
 * @returns The column builder.
 */
const caseIdColumn = (name: string) =>
  varchar(name, { length: CASE_ID_LENGTH });

/** Columns of a case (shared by `cases` and `seed_cases`). */
const caseColumns = () => ({
  id: caseIdColumn("id").primaryKey(),
  targetStudyId: uuid("target_study_id").notNull(),
  /** Null only in `seed_cases`: the restore assigns the default user. */
  assigneeId: uuid("assignee_id"),
  status: caseStatus("status").notNull().default("unread"),
  latestSeq: integer("latest_seq").notNull().default(0),
  holdUntil: timestampColumn("hold_until"),
  signedAt: timestampColumn("signed_at"),
  /** Demo-history case without images, never listed in the worklist. */
  isHistorical: boolean("is_historical").notNull().default(false),
  createdAt: timestampColumn("created_at").notNull().defaultNow(),
  updatedAt: timestampColumn("updated_at").notNull().defaultNow(),
});

/** Columns of a case → prior study link (shared by `case_priors` and `seed_case_priors`). */
const casePriorColumns = () => ({
  caseId: caseIdColumn("case_id").notNull(),
  studyId: uuid("study_id").notNull(),
  position: smallint("position").notNull(),
});

/** Columns of a report version (shared by `report_versions` and `seed_report_versions`). */
const reportVersionColumns = () => ({
  id: uuid("id").primaryKey().defaultRandom(),
  caseId: caseIdColumn("case_id").notNull(),
  seq: integer("seq").notNull(),
  kind: reportVersionKind("kind").notNull(),
  /** Words, character delta, key images added/removed: computed at insert. */
  stats: jsonb("stats").notNull(),
  /** ProseMirror JSON. */
  document: jsonb("document").notNull(),
  plainText: text("plain_text").notNull(),
  /** SHA-256 of the canonical document JSON. */
  documentHash: text("document_hash").notNull(),
  authorId: uuid("author_id"),
  createdAt: timestampColumn("created_at").notNull().defaultNow(),
});

/** Columns of a series level map (shared by `series_level_maps` and `seed_series_level_maps`). */
const seriesLevelMapColumns = () => ({
  id: uuid("id").primaryKey(),
  studyInstanceUid: text("study_instance_uid").notNull(),
  seriesInstanceUid: text("series_instance_uid").notNull(),
  /** `[{ label, kind: "vertebra" | "level", position: [x, y, z] }]` in patient coordinates (mm). */
  labels: jsonb("labels").notNull(),
});

/** Patients: synthetic identity and clinical history. */
export const patients = pgTable("patients", patientColumns());

/** Imaging studies (target or prior). */
export const studies = pgTable(
  "studies",
  {
    ...studyColumns(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
  },
  (table) => [uniqueIndex("studies_uid_idx").on(table.studyInstanceUid)],
);

/** Cases: a target study assigned to a radiologist, with the stored report status. */
export const cases = pgTable(
  "cases",
  {
    ...caseColumns(),
    targetStudyId: uuid("target_study_id")
      .notNull()
      .references(() => studies.id),
    assigneeId: uuid("assignee_id")
      .notNull()
      .references(() => users.id),
  },
  (table) => [
    index("cases_worklist_idx")
      .on(table.assigneeId, table.status, table.updatedAt)
      .where(sql`${table.isHistorical} = false`),
    index("cases_hold_idx")
      .on(table.holdUntil)
      .where(sql`${table.status} = 'on_hold'`),
  ],
);

/** Prior studies of a case, in display order. */
export const casePriors = pgTable(
  "case_priors",
  {
    ...casePriorColumns(),
    caseId: caseIdColumn("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    studyId: uuid("study_id")
      .notNull()
      .references(() => studies.id),
  },
  (table) => [
    primaryKey({ columns: [table.caseId, table.studyId] }),
    unique("case_priors_position_key").on(table.caseId, table.position),
  ],
);

/** Every version of every report, append-only; `(case_id, seq)` orders them. */
export const reportVersions = pgTable(
  "report_versions",
  {
    ...reportVersionColumns(),
    caseId: caseIdColumn("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => users.id),
    /**
     * Short form of the signature's HMAC ("3F9A-0C21-77B4-E5D8"), set on a signed version only; the
     * key of the public verification route.
     */
    signatureId: text("signature_id"),
    /** The signed payload ({@link SignaturePayload}) the HMAC was computed over; signed versions only. */
    signature: jsonb("signature"),
  },
  (table) => [
    unique("report_versions_case_seq_key").on(table.caseId, table.seq),
    uniqueIndex("report_versions_signature_idx").on(table.signatureId),
  ],
);

/** Key images: viewport captures referenced by id from report documents. */
export const keyImages = pgTable(
  "key_images",
  {
    /** UUIDv7 made by the client. */
    id: uuid("id").primaryKey(),
    caseId: caseIdColumn("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    sha256: text("sha256").notNull(),
    storageKey: text("storage_key").notNull(),
    mime: text("mime").notNull(),
    bytes: integer("bytes").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    studyInstanceUid: text("study_instance_uid").notNull(),
    seriesInstanceUid: text("series_instance_uid").notNull(),
    sopInstanceUid: text("sop_instance_uid").notNull(),
    frameNumber: integer("frame_number").notNull(),
    /** Window/level, zoom, pan at capture. */
    viewport: jsonb("viewport").notNull(),
    createdAt: timestampColumn("created_at").notNull().defaultNow(),
  },
  (table) => [index("key_images_case_idx").on(table.caseId)],
);

/** Vertebra and level labels with positions, per series. */
export const seriesLevelMaps = pgTable(
  "series_level_maps",
  seriesLevelMapColumns(),
  (table) => [
    uniqueIndex("series_level_maps_series_idx").on(table.seriesInstanceUid),
  ],
);

/** Voice sessions, like chats: per case or idle-separated. */
export const voiceSessions = pgTable(
  "voice_sessions",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    caseId: caseIdColumn("case_id").references(() => cases.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    startedAt: timestampColumn("started_at").notNull(),
    endedAt: timestampColumn("ended_at"),
  },
  (table) => [
    index("voice_sessions_user_idx").on(table.userId, table.startedAt),
    // One session per case and user, and one General session (no case) per user.
    unique("voice_sessions_user_case_key")
      .on(table.userId, table.caseId)
      .nullsNotDistinct(),
  ],
);

/** Spoken utterances of a voice session. */
export const voiceUtterances = pgTable(
  "voice_utterances",
  {
    id: uuid("id").primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => voiceSessions.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    mode: voiceMode("mode").notNull(),
    text: text("text").notNull(),
    confidence: real("confidence"),
    startedAt: timestampColumn("started_at").notNull(),
    endedAt: timestampColumn("ended_at").notNull(),
  },
  (table) => [
    unique("voice_utterances_session_seq_key").on(table.sessionId, table.seq),
  ],
);

/** Commands understood from an utterance and their execution. */
export const voiceSteps = pgTable(
  "voice_steps",
  {
    id: uuid("id").primaryKey(),
    utteranceId: uuid("utterance_id")
      .notNull()
      .references(() => voiceUtterances.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    commandId: text("command_id").notNull(),
    args: jsonb("args").notNull(),
    label: text("label").notNull(),
    source: voiceStepSource("source").notNull(),
    status: voiceStepStatus("status").notNull(),
    errorCode: text("error_code"),
    startedAt: timestampColumn("started_at"),
    finishedAt: timestampColumn("finished_at"),
  },
  (table) => [
    unique("voice_steps_utterance_seq_key").on(table.utteranceId, table.seq),
  ],
);

/** Intervals of active reading, the raw material of the statistics. */
export const readingIntervals = pgTable(
  "reading_intervals",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    caseId: caseIdColumn("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    startedAt: timestampColumn("started_at").notNull(),
    endedAt: timestampColumn("ended_at").notNull(),
    activeMs: integer("active_ms").notNull(),
    /** Continuous work stretch, split by a break of the configured length. */
    boutId: uuid("bout_id").notNull(),
  },
  (table) => [
    index("reading_intervals_user_idx").on(table.userId, table.startedAt),
  ],
);

/** One fact row per signed read, written in the sign transaction. */
export const caseReads = pgTable(
  "case_reads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Null for generated demo history whose case rows are not kept. */
    caseId: caseIdColumn("case_id").references(() => cases.id, {
      onDelete: "set null",
    }),
    openedAt: timestampColumn("opened_at").notNull(),
    signedAt: timestampColumn("signed_at").notNull(),
    activeMs: integer("active_ms").notNull(),
    wallMs: integer("wall_ms").notNull(),
    intervalCount: integer("interval_count").notNull(),
    boutId: uuid("bout_id"),
    positionInBout: integer("position_in_bout").notNull(),
    minutesIntoBout: integer("minutes_into_bout").notNull(),
    localHour: smallint("local_hour").notNull(),
    localWeekday: smallint("local_weekday").notNull(),
    localDate: date("local_date", { mode: "string" }).notNull(),
    priorsCount: smallint("priors_count").notNull(),
    ageBand: text("age_band").notNull(),
    sex: text("sex").notNull(),
    region: studyRegion("region").notNull(),
    wordCount: integer("word_count").notNull(),
    keyImageCount: integer("key_image_count").notNull(),
    lateralityFlags: integer("laterality_flags").notNull(),
    aiSuggestionsAccepted: integer("ai_suggestions_accepted").notNull(),
    validationFailures: integer("validation_failures").notNull(),
    reopenedDuringHold: boolean("reopened_during_hold").notNull(),
    conflicts: integer("conflicts").notNull(),
    /** Words of the prefilled draft (0 when the case had none). */
    prefillWordCount: integer("prefill_word_count").notNull().default(0),
    /** Words of the prefilled draft still in the signed report, in order (longest common subsequence). */
    prefillKeptWords: integer("prefill_kept_words").notNull().default(0),
    /** Spine levels with a finding in the signed report. */
    findingLevels: smallint("finding_levels").notNull().default(0),
    /** Prior studies whose series a viewer showed during the read. */
    priorsViewed: smallint("priors_viewed").notNull().default(0),
  },
  (table) => [
    index("case_reads_user_signed_idx").on(table.userId, table.signedAt),
  ],
);

/** Daily roll-up of reading activity, updated with each interval or signature. */
export const userDailyStats = pgTable(
  "user_daily_stats",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    casesSigned: integer("cases_signed").notNull().default(0),
    activeMs: integer("active_ms").notNull().default(0),
    firstActivityAt: timestampColumn("first_activity_at"),
    lastActivityAt: timestampColumn("last_activity_at"),
    boutCount: integer("bout_count").notNull().default(0),
    longestBoutMs: integer("longest_bout_ms").notNull().default(0),
    breakCount: integer("break_count").notNull().default(0),
    breakMs: integer("break_ms").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.userId, table.date] })],
);

/** Fixed-window counters per route class and key; `blocked_until` holds a sign-in backoff. */
export const rateLimits = pgTable(
  "rate_limits",
  {
    routeClass: text("route_class").notNull(),
    key: text("key").notNull(),
    windowStart: timestampColumn("window_start").notNull(),
    count: integer("count").notNull(),
    blockedUntil: timestampColumn("blocked_until"),
  },
  (table) => [primaryKey({ columns: [table.routeClass, table.key] })],
);

/** Applied mutations by `Idempotency-Key`, with the response to replay. */
export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    /** `METHOD path-template`. */
    route: text("route").notNull(),
    /** SHA-256 of the method, URL and body. */
    requestHash: text("request_hash").notNull(),
    status: integer("status").notNull(),
    body: jsonb("body"),
    createdAt: timestampColumn("created_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.key] }),
    index("idempotency_keys_created_idx").on(table.createdAt),
  ],
);

/** One-row table of dataset-wide values. */
export const meta = pgTable(
  "meta",
  {
    id: smallint("id").primaryKey().default(1),
    /** Grows on every demo reset; writes carrying an older epoch are refused. */
    datasetEpoch: integer("dataset_epoch").notNull().default(1),
    /** Version label of the loaded seed snapshot. */
    seedVersion: text("seed_version"),
    updatedAt: timestampColumn("updated_at").notNull().defaultNow(),
  },
  (table) => [check("meta_single_row", sql`${table.id} = 1`)],
);

/** Initial demo patients. */
export const seedPatients = pgTable("seed_patients", patientColumns());

/** Initial demo studies. */
export const seedStudies = pgTable("seed_studies", studyColumns());

/** Initial demo cases. */
export const seedCases = pgTable("seed_cases", caseColumns());

/** Initial demo case priors. */
export const seedCasePriors = pgTable(
  "seed_case_priors",
  casePriorColumns(),
  (table) => [primaryKey({ columns: [table.caseId, table.studyId] })],
);

/** Initial demo report versions (the prefills). */
export const seedReportVersions = pgTable(
  "seed_report_versions",
  reportVersionColumns(),
);

/** Initial demo series level maps. */
export const seedSeriesLevelMaps = pgTable(
  "seed_series_level_maps",
  seriesLevelMapColumns(),
);
