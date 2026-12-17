/**
 * The worklist query: one page of the user's cases, the per-status totals and the cursor of the
 * next page.
 *
 * Pages follow a keyset on the worklist sort, never an offset: the order is the sort column, then
 * the newest update, then the case id, so every row has one place, and the cursor carries the last
 * row's values of those columns (as Postgres prints them, so no precision is lost). A row that
 * changes between two pages moves by its new values; the client refreshes after every status
 * change it makes. The search keeps the cases whose patient name or accession holds every word.
 * Totals count every status twice: the cases that match the search, and all of the user's cases.
 * Each row carries what the list shows of its case: the target study, when the case arrived, its
 * priors (count and the latest prior's date) and the key images of the report's latest version.
 */
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { z } from "zod";
import { ERROR_CODES } from "@/modules/error/codes";
import type { Database } from "@/server/db";
import {
  caseStatus,
  casePriors,
  cases,
  patients,
  reportVersions,
  studies,
  studyRegion,
} from "@/server/db/schema";
import { readDatasetEpoch } from "@/server/epoch";
import { ApiError } from "@/server/http/errors";
import { CASE_ID_SCHEMA } from "@/server/http/schemas";
import { finalizeExpiredHolds, type CaseStatus } from "@/server/cases/service";
import { SORT_KEYS, type SortKey } from "@/modules/worklist/config";

/** Columns the worklist can be sorted by: the list the screen offers (`modules/worklist/config`). */
export const CASE_SORT_KEYS = SORT_KEYS;

/** A sort column. */
export type CaseSortKey = SortKey;

/** A sort direction. */
export type SortDirection = "asc" | "desc";

/** What a page is asked for. */
export interface CaseListQuery {
  /** Statuses to keep; every status when absent or empty. */
  statuses?: readonly CaseStatus[];
  /** Search text: every word must appear in the patient name or the accession. */
  search?: string;
  sort: CaseSortKey;
  order: SortDirection;
  /** The previous page's `nextCursor`; the first page when absent. */
  cursor?: string;
  /** Cases per page. */
  limit: number;
}

/** Case count per status. */
export type StatusTotals = Record<CaseStatus, number>;

/** One column of the keyset: its SQL, its Postgres type and how a cursor value of it is checked. */
interface KeyColumn {
  expression: SQL;
  type: string;
  direction: SortDirection;
  value: z.ZodType<string>;
}

/**
 * A sort column: a key column without its direction; `inverted` runs it against the asked order
 * (the time in queue grows as the arrival time falls).
 */
type SortColumn = Omit<KeyColumn, "direction"> & { inverted?: boolean };

/** The expressions a sort may read besides the row's own columns. */
interface SortExpressions {
  /** A case's prior count. */
  priors: SQL;
  /** Key images in the latest version of a case's report. */
  keyImages: SQL;
}

/** A cursor value of an integer column. */
const INTEGER_VALUE = z.string().regex(/^-?\d{1,10}$/);

/** A cursor value of a timestamp column, as Postgres prints it. */
const TIMESTAMP_VALUE = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d{1,6})?([+-]\d{2}(:?\d{2}){0,2}|Z)?$/,
  );

/**
 * The keyset of a sort: the sort column, the newest update (unless it is the sort column) and the id.
 *
 * @param sort - Sort column.
 * @param order - Its direction.
 * @param expressions - The computed values a sort may read ({@link SortExpressions}).
 * @returns The key columns, most significant first.
 */
const keyColumns = (
  sort: CaseSortKey,
  order: SortDirection,
  { priors, keyImages }: SortExpressions,
): KeyColumn[] => {
  const sortColumns: Record<CaseSortKey, SortColumn> = {
    patientName: {
      expression: sql`${patients.displayName}`,
      type: "text",
      value: z.string().max(400),
    },
    ageYears: {
      expression: sql`${patients.ageYears}`,
      type: "integer",
      value: INTEGER_VALUE,
    },
    region: {
      expression: sql`${studies.region}`,
      type: "study_region",
      value: z.enum(studyRegion.enumValues),
    },
    studyDate: {
      expression: sql`${studies.studyDate}`,
      type: "date",
      value: z.iso.date(),
    },
    priorsCount: { expression: priors, type: "integer", value: INTEGER_VALUE },
    status: {
      expression: sql`${cases.status}`,
      type: "case_status",
      value: z.enum(caseStatus.enumValues),
    },
    updatedAt: {
      expression: sql`${cases.updatedAt}`,
      type: "timestamptz",
      value: TIMESTAMP_VALUE,
    },
    accession: {
      expression: sql`${studies.accession}`,
      type: "text",
      value: z.string().max(400),
    },
    description: {
      expression: sql`${studies.description}`,
      type: "text",
      value: z.string().max(400),
    },
    receivedAt: {
      expression: sql`${cases.createdAt}`,
      type: "timestamptz",
      value: TIMESTAMP_VALUE,
    },
    waiting: {
      expression: sql`${cases.createdAt}`,
      type: "timestamptz",
      value: TIMESTAMP_VALUE,
      inverted: true,
    },
    keyImagesCount: {
      expression: keyImages,
      type: "integer",
      value: INTEGER_VALUE,
    },
  };
  const { inverted, ...sortColumn } = sortColumns[sort];
  return [
    {
      ...sortColumn,
      direction: inverted ? (order === "asc" ? "desc" : "asc") : order,
    },
    ...(sort === "updatedAt"
      ? []
      : [{ ...sortColumns.updatedAt, direction: "desc" as const }]),
    {
      expression: sql`${cases.id}`,
      type: "text",
      direction: "asc",
      value: CASE_ID_SCHEMA,
    },
  ];
};

/** The decoded cursor. */
const CURSOR_SCHEMA = z
  .object({
    sort: z.enum(CASE_SORT_KEYS),
    order: z.enum(["asc", "desc"]),
    values: z.array(z.string()).min(1).max(3),
  })
  .strict();

/**
 * Writes the cursor after a row.
 *
 * @param sort - Sort column.
 * @param order - Its direction.
 * @param values - The row's key values, as Postgres prints them.
 * @returns An opaque base64url string.
 */
export const encodeCursor = (
  sort: CaseSortKey,
  order: SortDirection,
  values: readonly string[],
): string =>
  Buffer.from(JSON.stringify({ sort, order, values })).toString("base64url");

/**
 * Reads a cursor and checks it belongs to the sort.
 *
 * @param cursor - The client's cursor.
 * @param columns - Key columns of the asked sort.
 * @param sort - Asked sort column.
 * @param order - Asked direction.
 * @returns The key values, one per column.
 * @throws ApiError 422 VALIDATION_FAILED for a cursor that is not ours, of another sort, or whose
 *   values do not fit their columns.
 */
export const decodeCursor = (
  cursor: string,
  columns: readonly KeyColumn[],
  sort: CaseSortKey,
  order: SortDirection,
): string[] => {
  const refuse = (debug: string) =>
    new ApiError(422, ERROR_CODES.VALIDATION_FAILED, debug);
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw refuse("Cursor is not readable");
  }
  const parsed = CURSOR_SCHEMA.safeParse(raw);
  if (!parsed.success) throw refuse("Cursor has an unknown shape");
  const { values } = parsed.data;
  if (parsed.data.sort !== sort || parsed.data.order !== order)
    throw refuse("Cursor belongs to another sort");
  if (
    values.length !== columns.length ||
    columns.some(
      (column, index) => !column.value.safeParse(values[index]).success,
    )
  )
    throw refuse("Cursor values do not fit the sort");
  return values;
};

/**
 * The rows strictly after a cursor in keyset order: for each column, the earlier columns equal and
 * this one past the cursor in its own direction.
 *
 * @param columns - Key columns, most significant first.
 * @param values - The cursor's values, one per column.
 * @returns The condition.
 */
export const afterCursor = (
  columns: readonly KeyColumn[],
  values: readonly string[],
): SQL => {
  const cursorValue = (index: number) =>
    sql`cast(${values[index]} as ${sql.raw(columns[index].type)})`;
  return or(
    ...columns.map((column, index) =>
      and(
        ...columns
          .slice(0, index)
          .map(
            (earlier, earlierIndex) =>
              sql`${earlier.expression} = ${cursorValue(earlierIndex)}`,
          ),
        column.direction === "asc"
          ? sql`${column.expression} > ${cursorValue(index)}`
          : sql`${column.expression} < ${cursorValue(index)}`,
      ),
    ),
  ) as SQL;
};

/**
 * Escapes the LIKE wildcards of a word.
 *
 * @param word - Search word.
 * @returns The word with `\`, `%` and `_` escaped.
 */
const escapeLike = (word: string) => word.replace(/[\\%_]/g, "\\$&");

/**
 * The search condition: every word in the patient name or the accession, case-insensitive.
 *
 * @param search - Search text; blank means no condition.
 * @returns The condition, or `undefined`.
 */
export const searchCondition = (
  search: string | undefined,
): SQL | undefined => {
  const words = (search ?? "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return undefined;
  return and(
    ...words.map((word) => {
      const pattern = `%${escapeLike(word)}%`;
      return or(
        ilike(patients.displayName, pattern),
        ilike(studies.accession, pattern),
      );
    }),
  );
};

/**
 * One page of the worklist with its totals.
 *
 * @param database - Database.
 * @param userId - Session user.
 * @param query - Statuses, search, sort, cursor and page size.
 * @param now - Current time (expired holds are finalized first).
 * @returns `cases` (the page, in order), `nextCursor` (`null` on the last page), `totals` (per
 *   status, the cases matching the search), `unfilteredTotals` (per status, every case of the
 *   user) and `datasetEpoch`.
 * @throws ApiError 422 for a cursor of another sort or not ours ({@link decodeCursor}).
 */
export const listCases = async (
  database: Database,
  userId: string,
  query: CaseListQuery,
  now: Date,
) => {
  await finalizeExpiredHolds(database, now);
  const priorCounts = database
    .select({
      caseId: casePriors.caseId,
      priors: count().as("priors"),
      lastPriorDate: sql<string>`max(${studies.studyDate})::text`.as(
        "last_prior_date",
      ),
    })
    .from(casePriors)
    .innerJoin(studies, eq(studies.id, casePriors.studyId))
    .groupBy(casePriors.caseId)
    .as("prior_counts");
  const priors = sql<number>`coalesce(${priorCounts.priors}, 0)::int`;
  const keyImages = sql<number>`(
    select count(*)::int
    from ${reportVersions} as latest,
      jsonb_path_query(latest.document, 'strict $.**?(@.type == "keyImage")')
    where latest.case_id = ${cases.id} and latest.seq = ${cases.latestSeq}
  )`;
  const columns = keyColumns(query.sort, query.order, { priors, keyImages });
  const cursorValues = query.cursor
    ? decodeCursor(query.cursor, columns, query.sort, query.order)
    : null;
  const owned = and(
    eq(cases.assigneeId, userId),
    eq(cases.isHistorical, false),
  );
  const search = searchCondition(query.search);
  const rows = await database
    .select({
      id: cases.id,
      status: cases.status,
      holdUntil: cases.holdUntil,
      signedAt: cases.signedAt,
      updatedAt: cases.updatedAt,
      latestSeq: cases.latestSeq,
      patientName: patients.displayName,
      sex: patients.sex,
      ageYears: patients.ageYears,
      accession: studies.accession,
      studyDate: studies.studyDate,
      region: studies.region,
      description: studies.description,
      receivedAt: cases.createdAt,
      priorsCount: priors,
      lastPriorDate: sql<string | null>`${priorCounts.lastPriorDate}`,
      keyImagesCount: keyImages,
      keys: sql<string[]>`array[${sql.join(
        columns.map((column) => sql`(${column.expression})::text`),
        sql`, `,
      )}]`,
    })
    .from(cases)
    .innerJoin(studies, eq(studies.id, cases.targetStudyId))
    .innerJoin(patients, eq(patients.id, studies.patientId))
    .leftJoin(priorCounts, eq(priorCounts.caseId, cases.id))
    .where(
      and(
        owned,
        query.statuses?.length
          ? or(...query.statuses.map((status) => eq(cases.status, status)))
          : undefined,
        search,
        cursorValues ? afterCursor(columns, cursorValues) : undefined,
      ),
    )
    .orderBy(
      ...columns.map((column) =>
        column.direction === "asc"
          ? asc(column.expression)
          : desc(column.expression),
      ),
    )
    .limit(query.limit + 1);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  const counted = await database
    .select({
      status: cases.status,
      all: sql<number>`count(*)::int`,
      matching: search
        ? sql<number>`(count(*) filter (where ${search}))::int`
        : sql<number>`count(*)::int`,
    })
    .from(cases)
    .innerJoin(studies, eq(studies.id, cases.targetStudyId))
    .innerJoin(patients, eq(patients.id, studies.patientId))
    .where(owned)
    .groupBy(cases.status);
  const totalsOf = (field: "all" | "matching"): StatusTotals =>
    Object.fromEntries(
      caseStatus.enumValues.map((status) => [
        status,
        counted.find((row) => row.status === status)?.[field] ?? 0,
      ]),
    ) as StatusTotals;
  return {
    cases: page.map(({ keys: _keys, ...row }) => row),
    nextCursor:
      rows.length > query.limit && last
        ? encodeCursor(query.sort, query.order, last.keys)
        : null,
    totals: totalsOf("matching"),
    unfilteredTotals: totalsOf("all"),
    datasetEpoch: await readDatasetEpoch(database),
  };
};
