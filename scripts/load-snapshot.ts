/**
 * Loads a private demo snapshot into the database: validates and converts it, replaces the `seed_*`
 * tables, restores the working tables from them (every case `unread`, assigned to the default user,
 * one prefilled report version) and raises `meta.dataset_epoch`, all in one transaction. A re-run
 * replaces the demo set. The DICOMweb files themselves are not touched: they live in storage already.
 *
 * Usage (from the repository root):
 *   npx tsx --require ./scripts/yamlRequire.cjs scripts/load-snapshot.ts <snapshot.json>
 *     [--dicomweb <folder>] [--pglite <folder>]
 *
 * - `--dicomweb`: folder of the snapshot's DICOMweb files, read for the level map geometry
 *   (`studies/<study>/series/<series>/metadata.json` or `.../metadata`); defaults to `dicomweb/`
 *   beside the snapshot.
 * - Target: exactly one of `DATABASE_URL` (Neon) or `--pglite <folder>` (an embedded database, which
 *   must not be open in another process, e.g. a running dev server). Neither or both is refused, so an
 *   unset variable never falls through to a local database.
 *
 * Exits non-zero, writing nothing, when the snapshot has any problem; every problem is printed.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { openPgliteDatabase, schema, type Database } from "@/server/db";
import { meta } from "@/server/db/schema";
import { restoreWorkingFromSeed, writeSeedSnapshot } from "@/server/demo/seed";
import {
  convertSnapshot,
  readInstanceGeometry,
  SNAPSHOT_INPUT_SCHEMA,
  SnapshotError,
  snapshotVersion,
  type SeriesGeometryReader,
} from "@/server/demo/snapshot";

/**
 * Reads the command line.
 *
 * @param argv - Arguments after the script name.
 * @returns Snapshot path, DICOMweb folder and embedded database folder (`null` without `--pglite`).
 * @throws Error when the snapshot path is missing, an option lacks its value, or the target is not
 *   exactly one of `DATABASE_URL` and `--pglite`.
 */
const parseArguments = (argv: string[]) => {
  const positional: string[] = [];
  const options = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument.startsWith("--")) {
      positional.push(argument);
      continue;
    }
    const value = argv[index + 1];
    if (!value) throw new Error(`Option ${argument} needs a value`);
    options.set(argument, value);
    index += 1;
  }
  const [snapshotPath] = positional;
  if (!snapshotPath)
    throw new Error(
      "Usage: load-snapshot.ts <snapshot.json> [--dicomweb <folder>] [--pglite <folder>]",
    );
  const pglite = options.get("--pglite");
  if (Boolean(pglite) === Boolean(process.env.DATABASE_URL))
    throw new Error(
      "Name exactly one target: DATABASE_URL (Neon) or --pglite <folder> (embedded database)",
    );
  const resolvedSnapshot = path.resolve(snapshotPath);
  return {
    snapshotPath: resolvedSnapshot,
    dicomwebDir: path.resolve(
      options.get("--dicomweb") ??
        path.join(path.dirname(resolvedSnapshot), "dicomweb"),
    ),
    pgliteDir: pglite ? path.resolve(pglite) : null,
  };
};

/**
 * Geometry reader over a local DICOMweb folder.
 *
 * @param dicomwebDir - Folder holding `studies/`.
 * @returns The reader; a series without a metadata file yields no geometry.
 */
const folderGeometryReader =
  (dicomwebDir: string): SeriesGeometryReader =>
  (studyInstanceUid, seriesInstanceUid) => {
    const base = path.join(
      dicomwebDir,
      "studies",
      studyInstanceUid,
      "series",
      seriesInstanceUid,
    );
    const file = [`${base}/metadata.json`, `${base}/metadata`].find(existsSync);
    return file
      ? readInstanceGeometry(JSON.parse(readFileSync(file, "utf8")))
      : new Map();
  };

/**
 * Opens the target database.
 *
 * @param pgliteDir - Embedded database folder, or `null` to use `DATABASE_URL`.
 * @returns The database, a label for the log, and its closer.
 */
const openTarget = async (pgliteDir: string | null) => {
  const connectionString = process.env.DATABASE_URL;
  if (!pgliteDir && connectionString) {
    const { Pool } = await import("@neondatabase/serverless");
    const { drizzle } = await import("drizzle-orm/neon-serverless");
    const pool = new Pool({ connectionString });
    const database: Database = drizzle({ client: pool, schema });
    return {
      database,
      label: "Neon (DATABASE_URL)",
      close: () => pool.end(),
    };
  }
  if (!pgliteDir) throw new Error("No target database");
  const { database, close } = await openPgliteDatabase(pgliteDir);
  return { database, label: `PGlite ${pgliteDir}`, close };
};

const main = async () => {
  const { snapshotPath, dicomwebDir, pgliteDir } = parseArguments(
    process.argv.slice(2),
  );
  const bytes = readFileSync(snapshotPath);
  const parsed = SNAPSHOT_INPUT_SCHEMA.safeParse(
    JSON.parse(bytes.toString("utf8")),
  );
  if (!parsed.success)
    throw new SnapshotError(
      parsed.error.issues.map(
        (issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`,
      ),
    );
  const snapshot = convertSnapshot(
    parsed.data,
    folderGeometryReader(dicomwebDir),
    snapshotVersion(bytes),
  );
  const target = await openTarget(pgliteDir);
  try {
    await target.database.transaction(async (transaction) => {
      await writeSeedSnapshot(transaction, snapshot);
      await restoreWorkingFromSeed(transaction);
      await transaction.update(meta).set({
        datasetEpoch: sql`${meta.datasetEpoch} + 1`,
        updatedAt: new Date(),
      });
    });
    const [row] = await target.database
      .select({ epoch: meta.datasetEpoch, version: meta.seedVersion })
      .from(meta);
    console.info(
      `Loaded ${snapshot.version} into ${target.label}: ${snapshot.patients.length} patients, ${snapshot.studies.length} studies, ${snapshot.cases.length} cases, ${snapshot.casePriors.length} priors, ${snapshot.reportVersions.length} prefilled reports, ${snapshot.seriesLevelMaps.length} level maps; dataset epoch ${row?.epoch}.`,
    );
  } finally {
    await target.close();
  }
};

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
