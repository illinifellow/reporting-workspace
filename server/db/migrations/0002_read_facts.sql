ALTER TABLE "case_reads" ADD COLUMN "prefill_word_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "case_reads" ADD COLUMN "prefill_kept_words" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "case_reads" ADD COLUMN "finding_levels" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "case_reads" ADD COLUMN "priors_viewed" smallint DEFAULT 0 NOT NULL;