/**
 * The outbound journal and one pass over it: order, lanes, supersession, replay, refusals, the
 * dataset reset and the network going away. Breaks if writes leave out of order, a refused write
 * lets the rest of its lane overtake it, a newer report text sends the older one too, an outage loses
 * a write, or a reset dataset's writes are sent.
 */
import { ApiRequestError } from "@/modules/http";
import { drainJournal, type DrainEvent } from "@/modules/outbox/drain";
import {
  appendWrite,
  discardRows,
  dropEpoch,
  listRows,
  removeRow,
  rewindRows,
  updateRow,
  type OutboxWrite,
} from "@/modules/outbox/journal";
import { WorkspaceDatabase, type OutboxRow } from "@/modules/storage";

let database: WorkspaceDatabase;
let testNumber = 0;

beforeEach(async () => {
  testNumber += 1;
  database = new WorkspaceDatabase(`outbox-test-${testNumber}`);
  await database.open();
});

afterEach(() => database.close());

/** A write of a lane. */
const write = (
  lane: string,
  kind: string,
  extra: Partial<OutboxWrite> = {},
): OutboxWrite => ({
  lane,
  kind,
  epoch: 1,
  request: { path: `/api/${lane}/${kind}`, method: "POST", body: { kind } },
  ...extra,
});

/** Runs one pass over the test database with a scripted server. */
const pass = (
  answer: (row: OutboxRow) => unknown | Promise<unknown>,
  events: DrainEvent[] = [],
) =>
  drainJournal(
    {
      list: () => listRows(database),
      update: (seq, changes) => updateRow(seq, changes, database),
      remove: (seq) => removeRow(seq, database),
      dropEpoch: (epoch) => dropEpoch(epoch, database),
    },
    async (row) => answer(row),
    (event) => events.push(event),
  );

/** A refusal. */
const refuse = (status: number, code: string | null = null) => {
  throw new ApiRequestError(status, code as never, null, null, null);
};

describe("outbound journal", () => {
  it("sends every write in the order it was made and empties the journal", async () => {
    await appendWrite(write("case-a", "version"), database);
    await appendWrite(write("case-b", "version"), database);
    await appendWrite(write("case-a", "sign"), database);
    const sent: string[] = [];
    const outcome = await pass((row) => sent.push(row.request.path));
    expect(sent).toEqual([
      "/api/case-a/version",
      "/api/case-b/version",
      "/api/case-a/sign",
    ]);
    expect(outcome.offline).toBe(false);
    expect(await listRows(database)).toEqual([]);
  });

  it("replaces a waiting report text with the newer one at the end of its lane", async () => {
    await appendWrite(
      write("case-a", "version", { supersedeKey: "version" }),
      database,
    );
    await appendWrite(write("case-a", "keyImage"), database);
    await appendWrite(
      write("case-a", "version", {
        supersedeKey: "version",
        request: {
          path: "/api/case-a/version",
          method: "POST",
          body: { text: "newer" },
        },
      }),
      database,
    );
    const rows = await listRows(database);
    expect(rows.map((row) => row.kind)).toEqual(["keyImage", "version"]);
    expect(rows[1].request.body).toEqual({ text: "newer" });
  });

  it("holds the rest of a lane behind a refused write, lets other lanes go, and replays after retry", async () => {
    await appendWrite(write("case-a", "version"), database);
    await appendWrite(write("case-a", "sign"), database);
    await appendWrite(write("case-b", "version"), database);
    const events: DrainEvent[] = [];
    await pass(
      (row) =>
        row.request.path === "/api/case-a/version"
          ? refuse(409, "REPORT_VERSION_CONFLICT")
          : "ok",
      events,
    );
    expect(events.map((event) => event.type)).toEqual([
      "sending",
      "refused",
      "sending",
      "sent",
    ]);
    const left = await listRows(database);
    expect(left.map((row) => [row.kind, row.state])).toEqual([
      ["version", "failed"],
      ["sign", "waiting"],
    ]);
    expect(left[0].error?.code).toBe("REPORT_VERSION_CONFLICT");
    await rewindRows(["failed"], database);
    const sent: string[] = [];
    await pass((row) => sent.push(row.request.path));
    expect(sent).toEqual(["/api/case-a/version", "/api/case-a/sign"]);
  });

  it("drops reading time the server refuses as invalid, lets its lane go on, and retries it after a server fault", async () => {
    // Was reported: a refused reading-time write showed a red notice and held two more behind it.
    await appendWrite(
      write("tracker.intervals", "tracker.intervals"),
      database,
    );
    await appendWrite(
      write("tracker.intervals", "tracker.intervals"),
      database,
    );
    const events: DrainEvent[] = [];
    let first = true;
    await pass(() => {
      if (!first) return "ok";
      first = false;
      return refuse(422, "VALIDATION_FAILED");
    }, events);
    expect(events.map((event) => event.type)).toEqual([
      "sending",
      "abandoned",
      "sending",
      "sent",
    ]);
    expect(await listRows(database)).toEqual([]);
    await appendWrite(
      write("tracker.intervals", "tracker.intervals"),
      database,
    );
    await pass(() => refuse(503));
    expect((await listRows(database)).map((row) => row.state)).toEqual([
      "waiting",
    ]);
  });

  it("keeps every write when the network goes, and sends them in order once it returns", async () => {
    await appendWrite(write("case-a", "version"), database);
    await appendWrite(write("case-a", "sign"), database);
    const events: DrainEvent[] = [];
    const outcome = await pass(() => refuse(0), events);
    expect(outcome.offline).toBe(true);
    const offline = events.find((event) => event.type === "offline");
    expect(offline && "rows" in offline ? offline.rows.length : 0).toBe(2);
    expect((await listRows(database)).map((row) => row.state)).toEqual([
      "waiting",
      "waiting",
    ]);
    const sent: string[] = [];
    await pass((row) => sent.push(row.request.path));
    expect(sent).toEqual(["/api/case-a/version", "/api/case-a/sign"]);
  });

  it("sends a sign queued offline after its version, with one idempotency key per write across attempts", async () => {
    await appendWrite(write("case-a", "version"), database);
    await appendWrite(write("case-a", "sign"), database);
    const keys: string[] = [];
    await pass((row) => {
      keys.push(row.request.idempotencyKey);
      return refuse(0);
    });
    await pass((row) => {
      keys.push(row.request.idempotencyKey);
      return row.kind === "sign" ? { status: "on_hold" } : "ok";
    });
    expect(keys).toHaveLength(3);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[1]);
  });

  it("drops the writes of a reset dataset and keeps writes outside the dataset", async () => {
    await appendWrite(write("case-a", "version"), database);
    await appendWrite(write("case-b", "sign"), database);
    await appendWrite(write("settings", "state", { epoch: null }), database);
    const events: DrainEvent[] = [];
    const sent: string[] = [];
    await pass((row) => {
      if (row.epoch === 1) refuse(409, "DATASET_EPOCH_STALE");
      sent.push(row.request.path);
    }, events);
    const dropped = events.find((event) => event.type === "dropped");
    expect(dropped && "rows" in dropped ? dropped.rows.length : 0).toBe(2);
    expect(sent).toEqual(["/api/settings/state"]);
    expect(await listRows(database)).toEqual([]);
  });

  it("keeps a write the server failed on waiting, holds its lane and asks for a later pass", async () => {
    await appendWrite(write("case-a", "version"), database);
    await appendWrite(write("case-a", "sign"), database);
    const outcome = await pass(() => {
      throw new ApiRequestError(503, null, null, 7, null);
    });
    expect(outcome).toMatchObject({ retry: true, retryAfterMs: 7000 });
    expect((await listRows(database)).map((row) => row.state)).toEqual([
      "waiting",
      "waiting",
    ]);
  });

  it("discards one write and never a write being sent", async () => {
    const first = await appendWrite(write("case-a", "sign"), database);
    await updateRow(first.seq ?? 0, { state: "sending" }, database);
    const second = await appendWrite(write("case-b", "sign"), database);
    const removed = await discardRows((row) => row.kind === "sign", database);
    expect(removed.map((row) => row.seq)).toEqual([second.seq]);
    expect((await listRows(database)).map((row) => row.seq)).toEqual([
      first.seq,
    ]);
  });
});
