# Validation

Nothing the client sends is trusted. This document lists every check between a request and the database, the report document rules, the sign checks, the Latin-only rule and the laterality check.

## Layers of input checks

Each API request passes these guards in order (`server/http/route.ts`, `server/http/body.ts`); the first that fails answers, nothing after it runs.

- **Media type** — a request body must be `application/json`; failure: 415 `UNSUPPORTED_MEDIA_TYPE`
- **Byte cap** — counted while the body streams in, before anything is buffered; failure: 413 `PAYLOAD_TOO_LARGE`
- **Shape guard** — nesting depth ≤ 64 and ≤ 50 000 values, by a linear scan before parsing; failure: 422 `PAYLOAD_TOO_COMPLEX`
- **Parse** — valid JSON; failure: 400 `MALFORMED_JSON`
- **Schema** — zod `.strict()` for params, query and body: types, ranges, lengths, enums, no unknown fields; failure: 422 `VALIDATION_FAILED` with `issues`
- **Domain** — document schema, Latin-only text, key image references, status rules; failure: 422 / 409 / 423 with their codes

The shape guard runs before `JSON.parse`, so a body nested a million levels deep is refused in linear time instead of overflowing the stack. Next's built-in body parser is off on every API route for this reason.

Byte caps live in `server/config.yaml` → `http`: 64 KiB by default, 1 MiB for report versions and state batches, 3 000 000 bytes for a key image upload (base64), 1 KiB for small commands such as sign. Depth and value limits are `http.maxJsonDepth` and `http.maxJsonNodes`.

Every identifier is checked for its format (UUIDs, short case ids, positive integers within 32 bits), every string has a length limit, every list a size limit. A case id that exists but belongs to another user answers 403 `CASE_FORBIDDEN`; one that does not exist answers 404.

## Report document

A report is ProseMirror JSON. The rules live once in `modules/report/schema.yaml` and `modules/report/schema.ts`, used by three readers: the editor builds its TipTap schema from them, the server checks every saved version against them, and the snapshot loader checks every prefill.

- **Node types** — document, paragraph, heading, bullet and ordered list, list item, text, hard break, key image, caption
- **Marks** — bold, italic, underline
- **Heading levels** — 1, 2, 3 (the prefill uses 2 for a section, 3 for a part of one)
- **Nodes in one document** — at most 5 000, the document node included
- **Text across the document** — at most 100 000 characters, captions included
- **Key images** — at most 60 per document
- **One caption** — at most 300 characters

The schema also fixes what may contain what (a key image is a top-level block holding exactly one caption; a caption holds inline text) and which attributes each node carries (a key image only its id). A document that breaks any of this is refused with 422 `INVALID_DOCUMENT` and the failing paths in `issues`.

Every key image id named in a document must belong to an image already uploaded for the same case: otherwise 422 `UNKNOWN_KEY_IMAGE`. The client keeps this order by sending the upload before the version in the same journal lane.

The server derives `plain_text`, the stats of the version (words, character delta, images added and removed) and the SHA-256 of the canonical document JSON itself; the client never supplies them.

### XSS

The document is stored as JSON and rendered only through the editor's schema, so markup inside text is text. No user input reaches `dangerouslySetInnerHTML`. Language-model answers pass the same Latin-only and schema checks as typed text before they enter a document.

## Latin-only text

Reports hold Latin text only. The allowed set: printable ASCII, tab and newline, plus `° ± × µ – — ’ “ ” … ≤ ≥` (`extraCharacters` in `modules/report/schema.yaml`).

- **In the editor** (`modules/report/editor/latinFilter.ts`): one guard over every transaction that adds text (typing, paste, drop, autocorrect, commands) removes characters outside the set from the inserted ranges and shows a short hint. Typographic look-alikes are kept as their Latin meaning first (`substitutes`: non-breaking and thin spaces become spaces, single curly quotes and low quotes become `'` and `,`, the non-breaking hyphen `-`, the bullet `-`, carriage returns are dropped).
- **Look-alike letters**: with Settings → Workflow → "Fix look-alike letters" on, letters of other alphabets that look like Latin ones are replaced by that Latin letter instead of being removed.
- **On the server**: every saved version is checked again; a character outside the set is refused with 422 `NON_LATIN_TEXT`, so a stored version can never hold one. Assistant text is cleaned with the same substitutes before it is checked.

## Sign checks (blocking)

The rules a report must pass before it can be signed live in `modules/signcheck/config.yaml` and run in two places from the same code: the editor shows them before Sign is pressed (red in the Checks panel, a count beside Sign), and the server refuses a sign that breaks one with 422 `REPORT_VALIDATION_FAILED`, listing the failing rule codes in `issues`. The editor reads them from `GET /api/report/sign-rules`.

A section starts at a heading of level 1 or 2 and runs to the next one. Section titles match case-insensitively, without a trailing colon.

| Code                 | Rule                                                                     |
| -------------------- | ------------------------------------------------------------------------ |
| `INDICATION_MISSING` | the report has a History section (History, Clinical history, Indication) |
| `INDICATION_EMPTY`   | that section holds text                                                  |
| `IMPRESSION_MISSING` | the report has a Conclusion section (Conclusion, Impression)             |
| `IMPRESSION_EMPTY`   | that section holds text; the last such section counts                    |

Sign also refuses:

- a document whose SHA-256 differs from the latest version's (409 `SIGN_HASH_MISMATCH`), so the signed report says exactly what the reader signed;
- a case already on hold or signed (423 `REPORT_LOCKED`).

## Warnings (never blocking)

The client's validator (`modules/validator`, rules switched in its `config.yaml`) adds warnings to the Checks panel:

- a key image with an empty caption;
- a key image, or a run of images placed together, with no text paragraph right before or after it.

## Laterality check

A deterministic reading of the report for sides that disagree, without a model (`modules/laterality/analyze.ts`, every word list and rule switch in `modules/laterality/config.yaml`). It runs 400 ms after the text settles, and when a report loads or is replaced.

**How it reads.** The text is split into sections (a heading, or a paragraph opening with a section title followed by `.` or `:`), blocks and sentences. Each side word (`left`, `right`, `bilateral`, `bilaterally`, `both sides`) that sits within 4 words of a structure word becomes a mention of level + structure + side. Structures: foramen (`foramen`, `foramina`, `foraminal`, `neural foramen`, `neuroforaminal`), recess (`lateral recess`, `subarticular`, `recess`), facet, nerve root, paracentral, extremity (`leg`, `arm`, `buttock`, `hip`, `shoulder`…). The level is taken from the sentence, or, without one, from the block's last level ("L4–L5: … right foraminal narrowing"). Joiners (`and`, `or`, `/`, `both`) make two sides in one phrase a "both", not a contradiction.

**Rules:**

- **`findingsConclusion`** — Findings and Conclusion give one level and structure different sides; fix: the Findings side goes into the Conclusion phrase
- **`bilateralMismatch`** — bilateral in one section, one side only in another; fix: none (Dismiss)
- **`sentenceContradiction`** — one clause gives one level and structure both sides, not joined as "left and right"; fix: none (Dismiss)
- **`captionText`** — a key image's caption (side from the DICOM geometry, level from the level map) disagrees with the text right before or after the image; fix: none (Dismiss)
- **`historyNotAddressed`** — the clinical history names a side the report never mentions (information only); fix: none (Dismiss)

Flagged phrases carry an amber "please re-check" highlight (a decoration, never stored). A fix is applied as one editor transaction, so Undo takes it back. The number of remarks still open at Sign is recorded in the read's statistics.

## AI answers

Generate conclusion and Review with AI (`server/assist`) validate what the model answers before anything reaches the report:

- **Conclusion** — the version `baseSeq` must still be the latest (otherwise 409, so an edit saved meanwhile wins); the answer must be 20–1200 characters of Latin text; the Conclusion section is then replaced or appended and saved as a `conclusion` version in one transaction.
- **Review** — at most 20 suggestions; each quote must occur exactly once in the report, inside one text node, and be at most 400 characters; others are dropped. Applying a suggestion therefore replaces exactly that place. A suggestion whose passage changed since the review is removed.
- The report text travels to the model in a separate `<report>` block, so nothing inside it reads as an instruction. At most 40 000 characters of report text are sent.

## Key image uploads

`PUT /api/key-images/{id}` (`server/keyimages/service.ts`) trusts nothing it is told about the bytes:

- the media type is read from the file signature (PNG or WebP only);
- at most 2 MiB before re-encoding;
- width and height between 16 and 4096 px;
- the pixels are re-encoded to WebP (quality 85) and stored under the SHA-256 of the stored bytes;
- the same id with the same pixels is a no-op; with other pixels or another case it is refused (409 `KEY_IMAGE_MISMATCH`).

A file with a forged extension or an image header around other content fails with 422 `INVALID_IMAGE`.
