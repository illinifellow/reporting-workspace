CREATE TYPE "public"."case_status" AS ENUM('unread', 'draft', 'on_hold', 'signed');--> statement-breakpoint
CREATE TYPE "public"."report_version_kind" AS ENUM('prefill', 'edit', 'restore', 'conflict', 'conclusion', 'signed');--> statement-breakpoint
CREATE TYPE "public"."session_role" AS ENUM('radiologist', 'tester', 'admin');--> statement-breakpoint
CREATE TYPE "public"."study_region" AS ENUM('cervical', 'lumbar');--> statement-breakpoint
CREATE TYPE "public"."voice_mode" AS ENUM('dictation', 'command');--> statement-breakpoint
CREATE TYPE "public"."voice_step_source" AS ENUM('fast', 'ai');--> statement-breakpoint
CREATE TYPE "public"."voice_step_status" AS ENUM('pending', 'running', 'done', 'failed', 'cancelled');--> statement-breakpoint
CREATE TABLE "case_priors" (
	"case_id" uuid NOT NULL,
	"study_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	CONSTRAINT "case_priors_case_id_study_id_pk" PRIMARY KEY("case_id","study_id"),
	CONSTRAINT "case_priors_position_key" UNIQUE("case_id","position")
);
--> statement-breakpoint
CREATE TABLE "case_reads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"case_id" uuid,
	"opened_at" timestamp with time zone NOT NULL,
	"signed_at" timestamp with time zone NOT NULL,
	"active_ms" integer NOT NULL,
	"wall_ms" integer NOT NULL,
	"interval_count" integer NOT NULL,
	"bout_id" uuid,
	"position_in_bout" integer NOT NULL,
	"minutes_into_bout" integer NOT NULL,
	"local_hour" smallint NOT NULL,
	"local_weekday" smallint NOT NULL,
	"local_date" date NOT NULL,
	"priors_count" smallint NOT NULL,
	"age_band" text NOT NULL,
	"sex" text NOT NULL,
	"region" "study_region" NOT NULL,
	"word_count" integer NOT NULL,
	"key_image_count" integer NOT NULL,
	"laterality_flags" integer NOT NULL,
	"ai_suggestions_accepted" integer NOT NULL,
	"validation_failures" integer NOT NULL,
	"reopened_during_hold" boolean NOT NULL,
	"conflicts" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"target_study_id" uuid NOT NULL,
	"assignee_id" uuid NOT NULL,
	"status" "case_status" DEFAULT 'unread' NOT NULL,
	"latest_seq" integer DEFAULT 0 NOT NULL,
	"hold_until" timestamp with time zone,
	"signed_at" timestamp with time zone,
	"is_historical" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"user_id" uuid NOT NULL,
	"key" text NOT NULL,
	"route" text NOT NULL,
	"request_hash" text NOT NULL,
	"status" integer NOT NULL,
	"body" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "idempotency_keys_user_id_key_pk" PRIMARY KEY("user_id","key")
);
--> statement-breakpoint
CREATE TABLE "key_images" (
	"id" uuid PRIMARY KEY NOT NULL,
	"case_id" uuid NOT NULL,
	"sha256" text NOT NULL,
	"storage_key" text NOT NULL,
	"mime" text NOT NULL,
	"bytes" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"study_instance_uid" text NOT NULL,
	"series_instance_uid" text NOT NULL,
	"sop_instance_uid" text NOT NULL,
	"frame_number" integer NOT NULL,
	"viewport" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "meta" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"dataset_epoch" integer DEFAULT 1 NOT NULL,
	"seed_version" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "meta_single_row" CHECK ("meta"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "patients" (
	"id" uuid PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"sex" text NOT NULL,
	"birth_date" date NOT NULL,
	"age_years" smallint NOT NULL,
	"weight_kg" real NOT NULL,
	"clinical_history" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"route_class" text NOT NULL,
	"key" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer NOT NULL,
	"blocked_until" timestamp with time zone,
	CONSTRAINT "rate_limits_route_class_key_pk" PRIMARY KEY("route_class","key")
);
--> statement-breakpoint
CREATE TABLE "reading_intervals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone NOT NULL,
	"active_ms" integer NOT NULL,
	"bout_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "report_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"kind" "report_version_kind" NOT NULL,
	"stats" jsonb NOT NULL,
	"document" jsonb NOT NULL,
	"plain_text" text NOT NULL,
	"document_hash" text NOT NULL,
	"author_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "report_versions_case_seq_key" UNIQUE("case_id","seq")
);
--> statement-breakpoint
CREATE TABLE "seed_case_priors" (
	"case_id" uuid NOT NULL,
	"study_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	CONSTRAINT "seed_case_priors_case_id_study_id_pk" PRIMARY KEY("case_id","study_id")
);
--> statement-breakpoint
CREATE TABLE "seed_cases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"target_study_id" uuid NOT NULL,
	"assignee_id" uuid,
	"status" "case_status" DEFAULT 'unread' NOT NULL,
	"latest_seq" integer DEFAULT 0 NOT NULL,
	"hold_until" timestamp with time zone,
	"signed_at" timestamp with time zone,
	"is_historical" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seed_patients" (
	"id" uuid PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"sex" text NOT NULL,
	"birth_date" date NOT NULL,
	"age_years" smallint NOT NULL,
	"weight_kg" real NOT NULL,
	"clinical_history" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seed_report_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"kind" "report_version_kind" NOT NULL,
	"stats" jsonb NOT NULL,
	"document" jsonb NOT NULL,
	"plain_text" text NOT NULL,
	"document_hash" text NOT NULL,
	"author_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seed_series_level_maps" (
	"id" uuid PRIMARY KEY NOT NULL,
	"study_instance_uid" text NOT NULL,
	"series_instance_uid" text NOT NULL,
	"labels" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seed_studies" (
	"id" uuid PRIMARY KEY NOT NULL,
	"study_instance_uid" text NOT NULL,
	"patient_id" uuid NOT NULL,
	"accession" text NOT NULL,
	"study_date" date NOT NULL,
	"region" "study_region" NOT NULL,
	"modality" text NOT NULL,
	"description" text NOT NULL,
	"series_count" integer NOT NULL,
	"instance_count" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "series_level_maps" (
	"id" uuid PRIMARY KEY NOT NULL,
	"study_instance_uid" text NOT NULL,
	"series_instance_uid" text NOT NULL,
	"labels" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "session_role" NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"idle_expires_at" timestamp with time zone NOT NULL,
	"absolute_expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"user_agent" text,
	"ip_hash" text
);
--> statement-breakpoint
CREATE TABLE "studies" (
	"id" uuid PRIMARY KEY NOT NULL,
	"study_instance_uid" text NOT NULL,
	"patient_id" uuid NOT NULL,
	"accession" text NOT NULL,
	"study_date" date NOT NULL,
	"region" "study_region" NOT NULL,
	"modality" text NOT NULL,
	"description" text NOT NULL,
	"series_count" integer NOT NULL,
	"instance_count" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_daily_stats" (
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"cases_signed" integer DEFAULT 0 NOT NULL,
	"active_ms" integer DEFAULT 0 NOT NULL,
	"first_activity_at" timestamp with time zone,
	"last_activity_at" timestamp with time zone,
	"bout_count" integer DEFAULT 0 NOT NULL,
	"longest_bout_ms" integer DEFAULT 0 NOT NULL,
	"break_count" integer DEFAULT 0 NOT NULL,
	"break_ms" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "user_daily_stats_user_id_date_pk" PRIMARY KEY("user_id","date")
);
--> statement-breakpoint
CREATE TABLE "user_state" (
	"user_id" uuid NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_state_user_id_key_pk" PRIMARY KEY("user_id","key")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"display_name" text NOT NULL,
	"handle" text NOT NULL,
	"avatar_seed" text NOT NULL,
	"timezone" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_handle_unique" UNIQUE("handle")
);
--> statement-breakpoint
CREATE TABLE "voice_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"case_id" uuid,
	"title" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "voice_steps" (
	"id" uuid PRIMARY KEY NOT NULL,
	"utterance_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"command_id" text NOT NULL,
	"args" jsonb NOT NULL,
	"label" text NOT NULL,
	"source" "voice_step_source" NOT NULL,
	"status" "voice_step_status" NOT NULL,
	"error_code" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "voice_steps_utterance_seq_key" UNIQUE("utterance_id","seq")
);
--> statement-breakpoint
CREATE TABLE "voice_utterances" (
	"id" uuid PRIMARY KEY NOT NULL,
	"session_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"mode" "voice_mode" NOT NULL,
	"text" text NOT NULL,
	"confidence" real,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone NOT NULL,
	CONSTRAINT "voice_utterances_session_seq_key" UNIQUE("session_id","seq")
);
--> statement-breakpoint
ALTER TABLE "case_priors" ADD CONSTRAINT "case_priors_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_priors" ADD CONSTRAINT "case_priors_study_id_studies_id_fk" FOREIGN KEY ("study_id") REFERENCES "public"."studies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_reads" ADD CONSTRAINT "case_reads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_reads" ADD CONSTRAINT "case_reads_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."cases"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cases" ADD CONSTRAINT "cases_target_study_id_studies_id_fk" FOREIGN KEY ("target_study_id") REFERENCES "public"."studies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cases" ADD CONSTRAINT "cases_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "key_images" ADD CONSTRAINT "key_images_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_intervals" ADD CONSTRAINT "reading_intervals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_intervals" ADD CONSTRAINT "reading_intervals_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_versions" ADD CONSTRAINT "report_versions_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_versions" ADD CONSTRAINT "report_versions_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studies" ADD CONSTRAINT "studies_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_daily_stats" ADD CONSTRAINT "user_daily_stats_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_state" ADD CONSTRAINT "user_state_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voice_sessions" ADD CONSTRAINT "voice_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voice_sessions" ADD CONSTRAINT "voice_sessions_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."cases"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voice_steps" ADD CONSTRAINT "voice_steps_utterance_id_voice_utterances_id_fk" FOREIGN KEY ("utterance_id") REFERENCES "public"."voice_utterances"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voice_utterances" ADD CONSTRAINT "voice_utterances_session_id_voice_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."voice_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "case_reads_user_signed_idx" ON "case_reads" USING btree ("user_id","signed_at");--> statement-breakpoint
CREATE INDEX "cases_worklist_idx" ON "cases" USING btree ("assignee_id","status","updated_at") WHERE "cases"."is_historical" = false;--> statement-breakpoint
CREATE INDEX "cases_hold_idx" ON "cases" USING btree ("hold_until") WHERE "cases"."status" = 'on_hold';--> statement-breakpoint
CREATE INDEX "idempotency_keys_created_idx" ON "idempotency_keys" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "key_images_case_idx" ON "key_images" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX "reading_intervals_user_idx" ON "reading_intervals" USING btree ("user_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "series_level_maps_series_idx" ON "series_level_maps" USING btree ("series_instance_uid");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_token_hash_idx" ON "sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "studies_uid_idx" ON "studies" USING btree ("study_instance_uid");--> statement-breakpoint
CREATE INDEX "voice_sessions_user_idx" ON "voice_sessions" USING btree ("user_id","started_at");