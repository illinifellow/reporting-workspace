/**
 * Server logger: one JSON line per call, warn/error to stderr, bound fields and error causes kept.
 * Breaks if a line stops being parseable JSON for the log pipeline or loses its request id.
 */
import { createLogger, setLogSink, type LogLevel } from "@/modules/logger";

describe("server logger", () => {
  const lines: { level: LogLevel; line: string }[] = [];
  beforeAll(() => setLogSink((level, line) => lines.push({ level, line })));
  afterAll(() => setLogSink(() => undefined));

  it("writes structured JSON lines with bound fields and a serialized error chain", () => {
    const log = createLogger({ requestId: "req_1" }).child({
      route: "GET /api/me",
    });
    log.info("request", { status: 200, durationMs: 12 });
    log.error(
      "failed",
      {},
      new Error("outer", {
        cause: Object.assign(new Error("inner"), { code: "ENOENT" }),
      }),
    );
    const [info, error] = lines.map(({ line }) => JSON.parse(line));
    expect(info).toMatchObject({
      level: "info",
      msg: "request",
      requestId: "req_1",
      route: "GET /api/me",
      status: 200,
      durationMs: 12,
    });
    expect(error).toMatchObject({
      level: "error",
      error: { message: "outer", cause: { message: "inner", code: "ENOENT" } },
    });
    expect(lines.map(({ level }) => level)).toEqual(["info", "error"]);
  });
});
