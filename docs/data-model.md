# Data model

The database is Postgres: Neon on the stand, an embedded PGlite locally and in tests. The schema has one source, `server/db/schema.ts` (Drizzle), which also yields the TypeScript row types; it is applied to the database directly (`database.schemaApply: push`, see [operations](operations.md#database-schema)), and the SQL migrations of `server/db/migrations` (`yarn db:generate`) take over once production starts. There are no database functions or triggers; every rule lives in server code.

Tables by group:

- **identity** — `organizations`, `users`, `sessions`, `user_state`
- **clinical data** — `patients`, `studies`, `cases`, `case_priors`, `series_level_maps`
- **reports** — `report_versions` (append-only), `key_images`
- **voice** — `voice_sessions`, `voice_utterances`, `voice_steps`
- **statistics** — `reading_intervals`, `case_reads`, `user_daily_stats`
- **infrastructure** — `rate_limits`, `idempotency_keys`, `meta`
- **initial demo** — `seed_patients`, `seed_studies`, `seed_cases`, `seed_case_priors`, `seed_report_versions`, `seed_series_level_maps`

All timestamps are `timestamp with time zone`.

## Enums

| Enum                  | Values                                                                       |
| --------------------- | ---------------------------------------------------------------------------- |
| `session_role`        | `radiologist`, `tester`, `admin`                                             |
| `case_status`         | `unread`, `draft`, `on_hold`, `signed`                                       |
| `report_version_kind` | `prefill`, `edit`, `restore`, `conflict`, `conclusion`, `signed`, `reopened` |
| `study_region`        | `cervical`, `lumbar`                                                         |
| `voice_mode`          | `dictation`, `command`                                                       |
| `voice_step_source`   | `fast`, `ai`                                                                 |
| `voice_step_status`   | `pending`, `running`, `done`, `failed`, `cancelled`                          |

## Identity

### `organizations`

The organization users belong to, printed on report PDFs. Only the boot seed (`server/organizations/seed.ts`) writes it; no route changes it.

| Column                     | Type        | Notes                                                      |
| -------------------------- | ----------- | ---------------------------------------------------------- |
| `id`                       | uuid        | primary key, random                                        |
| `name`, `address`, `email` | text        | printed in the PDF header                                  |
| `logo_key`                 | text        | storage key `organization-logos/<id>.png`; `null`: no logo |
| `logo_url`                 | text        | public `/api/organizations/<id>/logo`; `null`: no logo     |
| `created_at`, `updated_at` | timestamptz |                                                            |

### `users`

The radiologist profile. There is one user, created from `server/config.yaml` → `defaultUser`. No password hash is stored: passwords are checked against hashes in environment variables.

| Column                     | Type        | Notes                                                                                                                               |
| -------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `id`                       | uuid        | primary key, random                                                                                                                 |
| `display_name`             | text        | the name signed on reports                                                                                                          |
| `handle`                   | text        | unique                                                                                                                              |
| `title`                    | text        | signed after the name ("MD", "MD, PhD"); `null`: never set, so the boot seed may fill it from the config; `""`: cleared by the user |
| `organization_id`          | uuid        | → `organizations`; set by the boot seed for every user without one                                                                  |
| `is_default`               | boolean     | the person every sign-in opens as                                                                                                   |
| `avatar_seed`              | text        | seed of the generated portrait                                                                                                      |
| `timezone`                 | text        | latest IANA time zone the browser reported                                                                                          |
| `created_at`, `updated_at` | timestamptz |                                                                                                                                     |

### `sessions`

Sign-in sessions. The token itself is never stored, only its SHA-256.

| Column                       | Type         | Notes                                       |
| ---------------------------- | ------------ | ------------------------------------------- |
| `id`                         | uuid         | primary key                                 |
| `user_id`                    | uuid         | → `users`, cascade                          |
| `role`                       | session_role | decided by the password used                |
| `token_hash`                 | text         | unique index `sessions_token_hash_idx`      |
| `created_at`, `last_seen_at` | timestamptz  | last activity written at most once a minute |
| `idle_expires_at`            | timestamptz  | 12 h after the last request                 |
| `absolute_expires_at`        | timestamptz  | 7 days after sign-in                        |
| `revoked_at`                 | timestamptz  | set by sign-out                             |
| `user_agent`, `ip_hash`      | text         | the IP is stored hashed                     |

Index: `sessions_user_idx (user_id)`.

### `user_state`

Per-user key/value state mirrored from the browser (settings, layout, shortcuts, worklist view).

| Column       | Type        | Notes                           |
| ------------ | ----------- | ------------------------------- |
| `user_id`    | uuid        | → `users`, cascade              |
| `key`        | text        | e.g. `settings.preferences`     |
| `value`      | jsonb       | at most 64 KiB serialised       |
| `revision`   | integer     | grows with every applied change |
| `updated_at` | timestamptz |                                 |

Primary key `(user_id, key)`. A change carries the revision it was made from and applies only while that is still the stored revision (any revision for a key not stored yet); otherwise the answer is `stale` with the stored value and time.

## Clinical data

### `patients`

| Column             | Type     | Notes                        |
| ------------------ | -------- | ---------------------------- |
| `id`               | uuid     | primary key                  |
| `display_name`     | text     | fictional, recognisable name |
| `sex`              | text     | DICOM code `F`, `M` or `O`   |
| `birth_date`       | date     | synthetic                    |
| `age_years`        | smallint |                              |
| `weight_kg`        | real     |                              |
| `clinical_history` | text     |                              |

### `studies`

An imaging study, either the target of a case or a prior.

| Column                           | Type         | Notes                          |
| -------------------------------- | ------------ | ------------------------------ |
| `id`                             | uuid         | primary key                    |
| `study_instance_uid`             | text         | unique index `studies_uid_idx` |
| `patient_id`                     | uuid         | → `patients`                   |
| `accession`                      | text         | synthetic                      |
| `study_date`                     | date         |                                |
| `region`                         | study_region |                                |
| `modality`                       | text         |                                |
| `description`                    | text         | e.g. `MR LUMBAR SPINE`         |
| `series_count`, `instance_count` | integer      |                                |

### `cases`

A target study assigned to a radiologist, with the stored report status. A case id is a short token like an Instagram post code: 11 base62 characters (`modules/case/config.yaml`), random for a new case and derived from a label for generated demo cases, so a reseed keeps every address. Every `case_id` column has the same type.

| Column                     | Type        | Notes                                                     |
| -------------------------- | ----------- | --------------------------------------------------------- |
| `id`                       | varchar(11) | primary key; short case id such as `Bx7kQ2mZpLw`          |
| `target_study_id`          | uuid        | → `studies`                                               |
| `assignee_id`              | uuid        | → `users`                                                 |
| `status`                   | case_status | default `unread`                                          |
| `latest_seq`               | integer     | seq of the newest report version, default 0               |
| `hold_until`               | timestamptz | end of the hold while `on_hold`                           |
| `signed_at`                | timestamptz | moment of Sign                                            |
| `is_historical`            | boolean     | a demo-history case without images, never in the worklist |
| `created_at`, `updated_at` | timestamptz |                                                           |

Indexes:

- `cases_worklist_idx (assignee_id, status, updated_at) WHERE is_historical = false` — the worklist;
- `cases_hold_idx (hold_until) WHERE status = 'on_hold'` — finalising expired holds.

### `case_priors`

Prior studies of a case, in display order. Primary key `(case_id, study_id)`, unique `(case_id, position)`. `case_id` → `cases` (cascade), `study_id` → `studies`.

### `series_level_maps`

Vertebra and disc labels per series, drawn over the viewer and used to name the level of an axial key image.

- **`id`** — uuid; notes: primary key
- **`study_instance_uid`** — text
- **`series_instance_uid`** — text; notes: unique index `series_level_maps_series_idx`
- **`labels`** — jsonb; notes: `[{ label, kind: "vertebra" | "level", position: [x, y, z] }]`, patient coordinates (LPS, mm)

## Reports

### `report_versions`

Every version of every report, append-only. The report is not a field of the case: the case only points at its latest `seq`.

| Column          | Type                | Notes                                                                                                                                                    |
| --------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`            | uuid                | primary key                                                                                                                                              |
| `case_id`       | varchar(11)         | → `cases`, cascade                                                                                                                                       |
| `seq`           | integer             | 1, 2, 3… per case; unique `(case_id, seq)`                                                                                                               |
| `kind`          | report_version_kind | what produced it                                                                                                                                         |
| `stats`         | jsonb               | words, character delta, key images added and removed                                                                                                     |
| `document`      | jsonb               | ProseMirror JSON                                                                                                                                         |
| `plain_text`    | text                | derived on the server                                                                                                                                    |
| `document_hash` | text                | SHA-256 of the canonical document JSON                                                                                                                   |
| `author_id`     | uuid                | → `users`                                                                                                                                                |
| `signature_id`  | text                | signed versions only: short form of the HMAC (`XXXX-XXXX-XXXX-XXXX`), unique index `report_versions_signature_idx`, key of the public verification route |
| `signature`     | jsonb               | signed versions only: the payload the HMAC was computed over                                                                                             |
| `created_at`    | timestamptz         |                                                                                                                                                          |

Version kinds:

| Kind         | Written by                                                   |
| ------------ | ------------------------------------------------------------ |
| `prefill`    | the seed: the draft an unread case opens with                |
| `edit`       | autosave                                                     |
| `restore`    | Restore in the History panel                                 |
| `conflict`   | the result of a merge or a choice after a conflict           |
| `conclusion` | Generate conclusion                                          |
| `signed`     | the signed version                                           |
| `reopened`   | Reopen: the signed document again, no words added or removed |

A new version is accepted only on top of the latest: the client sends `baseSeq`, the server locks the case row, checks `baseSeq = latest_seq`, inserts `seq = baseSeq + 1` and moves `cases.latest_seq` and `cases.status` in the same transaction. Two tabs saving from the same version cannot both win; the loser gets 409 with the latest version.

### `key_images`

Viewport captures referenced by id from report documents. The pixels are a file in storage; the document holds only the id.

- **`id`** — uuid; notes: UUIDv7 made by the client; primary key
- **`case_id`** — varchar(11); notes: → `cases`, cascade; index `key_images_case_idx`
- **`sha256`** — text; notes: of the stored WebP
- **`storage_key`** — text; notes: `key-images/<sha256>.webp`
- **`mime`** — text; notes: `image/webp`
- **`bytes`, `width`, `height`** — integer
- **`study_instance_uid`, `series_instance_uid`, `sop_instance_uid`** — text; notes: where the frame came from
- **`frame_number`** — integer
- **`viewport`** — jsonb; notes: window/level, zoom, pan at capture
- **`created_at`** — timestamptz

The client uploads the image (`PUT /api/key-images/{id}`) before the version that references it, through the same ordered journal lane. A version that names an unknown key image is refused (422 `UNKNOWN_KEY_IMAGE`). The server re-encodes every upload to WebP and names the file by its hash, so one frame is stored once and a stored file never changes. Repeating an upload with the same id and the same pixels is a no-op; the same id with other pixels or for another case is refused (409 `KEY_IMAGE_MISMATCH`).

## Case and report lifecycle

```text
unread ──first edit──▶ draft ──Sign──▶ on_hold ──hold_until passes──▶ signed
   │                     ▲               │
   └───────Sign──────────┼───────────────┘ (unread can be signed directly)
                         └──Reopen before hold_until──┘
```

- **unread → draft:** the first version of any kind except `prefill`.
- **unread or draft → on_hold:** Sign, with `signed_at = now` and `hold_until = now + report.holdSeconds` (600 s). The signed document's hash must match the latest version.
- **on_hold → draft:** Reopen before `hold_until` appends a `reopened` version with the signed document, which is the base of the next save; the signed version stays in history and the read fact of that sign is removed.
- **on_hold → signed:** `hold_until` has passed. There is no background job: every read or write first runs one indexed UPDATE that finalises expired holds, so an expired hold is signed everywhere at once.
- Writes to a case on hold or signed are refused (423 `REPORT_LOCKED`); Reopen after the hold is refused (409 `HOLD_EXPIRED`).

## Voice

- **`voice_sessions`** — `id` (client's), `user_id` → users, `case_id` → cases (set null), `title`, `started_at`, `ended_at`; index `(user_id, started_at)`
- **`voice_utterances`** — `id`, `session_id` → sessions (cascade), `seq`, `mode`, `text`, `confidence`, `started_at`, `ended_at`; unique `(session_id, seq)`
- **`voice_steps`** — `id`, `utterance_id` → utterances (cascade), `seq`, `command_id`, `args`, `label`, `source`, `status`, `error_code`, `started_at`, `finished_at`; unique `(utterance_id, seq)`

Ids are the client's, so a replayed utterance inserts nothing twice.

## Statistics

### `reading_intervals`

Stretches of active reading sent by the client's activity tracker.

| Column                   | Type        | Notes                                                        |
| ------------------------ | ----------- | ------------------------------------------------------------ |
| `id`                     | uuid        | client's id                                                  |
| `user_id`                | uuid        | cascade                                                      |
| `case_id`                | varchar(11) | cascade                                                      |
| `started_at`, `ended_at` | timestamptz | at most 240 minutes apart                                    |
| `active_ms`              | integer     |                                                              |
| `bout_id`                | uuid        | continuous stretch; a gap of 15 min or more starts a new one |

Index `reading_intervals_user_idx (user_id, started_at)`.

### `case_reads`

One fact row per signed read, written in the sign transaction. Columns: `user_id`, `case_id` (null for generated history), `opened_at`, `signed_at`, `active_ms`, `wall_ms`, `interval_count`, `bout_id`, `position_in_bout`, `minutes_into_bout`, `local_hour`, `local_weekday`, `local_date`, `priors_count`, `age_band`, `sex`, `region`, `word_count`, `key_image_count`, `laterality_flags`, `ai_suggestions_accepted`, `validation_failures`, `reopened_during_hold`, `conflicts`, `prefill_word_count`, `prefill_kept_words` (words of the prefill still in the signed report, in order), `finding_levels` (spine levels with a finding), `priors_viewed`. Local values are computed at insert from `users.timezone` (fallback `stats.defaultTimezone`). Index `case_reads_user_signed_idx (user_id, signed_at)`.

### `user_daily_stats`

Daily roll-up per user and local date: `cases_signed`, `active_ms`, `first_activity_at`, `last_activity_at`, `bout_count`, `longest_bout_ms`, `break_count`, `break_ms`. Primary key `(user_id, date)`. Recomputed for one date from that date's intervals and read facts whenever an interval batch or a signature touches it, so it never drifts from its sources.

## Infrastructure

- **`rate_limits`** — fixed-window counters per route class and key; `blocked_until` holds a sign-in backoff; key: `(route_class, key)`
- **`idempotency_keys`** — applied mutations by `Idempotency-Key`: route, request hash, status, body to replay; key: `(user_id, key)`, index on `created_at`
- **`meta`** — one row (`id = 1`, checked): `dataset_epoch`, `seed_version`, `updated_at`; key: `id`

## Initial demo state (`seed_*`)

`seed_patients`, `seed_studies`, `seed_cases`, `seed_case_priors`, `seed_report_versions` and `seed_series_level_maps` are column-for-column copies of the clinical and report tables. They hold the initial demo state and are filled by a loader outside migrations: the phantom generator locally and in tests, the private snapshot loader on the stand. `seed_cases.assignee_id` is null; the restore assigns the default user.

Restoring (`restoreWorkingFromSeed`, used by the loader and by the demo reset) deletes work data and copies the seed back: every case `unread`, one `prefill` version each. See [operations.md](operations.md#demo-data).

## Browser storage

The browser keeps its own IndexedDB database (`modules/storage/db.ts`, Dexie, versioned):

- `settings` — one row per setting key, including the synced `user_state` keys with their revisions;
- `meta` — bookkeeping (the stored dataset epoch);
- `reportDrafts` — per case, the text typed since the last saved version and the version it grew from;
- `keyImageOutbox` and `outbox` — the key image bytes waiting for upload and the outbound journal (`modules/outbox/journal.ts`);
- `local` — values of this browser only, shared by its windows and never synced (the last signed-in person, the window family editing a case, voice phrases already carried out).

The schema is at Dexie version 5. Values older versions kept in `localStorage` are moved into `local` on page load and the old keys removed (`modules/storage/legacy.ts`, `legacy.yaml`).

Synced keys: `settings.preferences`, `workstation.shell`, `shortcuts.overrides`, `worklist.view`.
