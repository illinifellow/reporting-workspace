/**
 * Logger of the Reporting Workspace, shared by the server and the browser.
 *
 * On the server every call writes ONE JSON line, shaped for the Vercel log pipeline: `info` and
 * `debug` to stdout, `warn` and `error` to stderr. A line carries `time`, `level`, `msg` and the
 * structured fields given (`requestId`, `route`, `status`, `durationMs`, `code`…), plus a serialized
 * `error` when one is passed. In the browser only `warn` and `error` reach the console: the console
 * carries real problems, never chatter. A browser `error` also carries the snapshot of what the client
 * held, from the source the store registers ({@link setFailureSnapshot}).
 *
 * Fields are primitives by type, and callers pass identifiers and measurements only — never request
 * bodies, report text, passwords or patient data. `child` binds fields (a request id) to every line.
 */

/** Severity of one log line. */
export type LogLevel = "debug" | "info" | "warn" | "error";

/** A structured field value: primitives only, so no object (and no payload) slips into a line. */
export type LogFieldValue = string | number | boolean | null | undefined;

/** Structured fields of a line. */
export type LogFields = Record<string, LogFieldValue>;

/** A logger bound to a set of fields. */
export interface Logger {
  /** Developer detail; server stdout only. */
  debug: (message: string, fields?: LogFields) => void;
  /** Normal events; server stdout only. */
  info: (message: string, fields?: LogFields) => void;
  /** Something unexpected but handled; server stderr, browser console. */
  warn: (message: string, fields?: LogFields, error?: unknown) => void;
  /** A failure; server stderr, browser console. */
  error: (message: string, fields?: LogFields, error?: unknown) => void;
  /**
   * Returns a logger adding `fields` to every line, after the parent's.
   *
   * @param fields - Fields to bind.
   * @returns The child logger.
   */
  child: (fields: LogFields) => Logger;
}

/** A serialized error: name, message, code, stack and its cause, nothing else. */
export interface SerializedError {
  name: string;
  message: string;
  code?: string;
  stack?: string;
  cause?: SerializedError;
}

/** Deepest `cause` chain followed. */
const MAX_CAUSE_DEPTH = 4;

/**
 * Serializes a thrown value for a log line, following `cause` (drivers wrap the real failure).
 *
 * @param error - Anything thrown.
 * @param depth - Current cause depth (internal).
 * @returns `{ name, message, code?, stack, cause? }` for an `Error`, `{ name: "NonError", message }`
 *   otherwise.
 */
export const serializeError = (error: unknown, depth = 0): SerializedError => {
  if (!(error instanceof Error))
    return { name: "NonError", message: String(error) };
  const code = (error as { code?: unknown }).code;
  return {
    name: error.name,
    message: error.message,
    ...(typeof code === "string" ? { code } : {}),
    stack: error.stack,
    ...(error.cause !== undefined && depth < MAX_CAUSE_DEPTH
      ? { cause: serializeError(error.cause, depth + 1) }
      : {}),
  };
};

/** Line sink: where one formatted line goes. Replaceable in tests. */
export type LogSink = (level: LogLevel, line: string) => void;

/** Builds what the client holds at the moment of a failure; see {@link setFailureSnapshot}. */
export type FailureSnapshotSource = () => object;

/** Source of the snapshot attached to browser failures; none until the store registers one. */
let failureSnapshot: FailureSnapshotSource | null = null;

/**
 * Registers what a browser failure line carries besides its fields: the state the client held
 * (each slice's view, request and error state, the open case), since a failure that never reached
 * the server leaves nothing in the server's logs.
 *
 * @param source - Builds the snapshot on each failure, or `null` to stop attaching one.
 */
export const setFailureSnapshot = (
  source: FailureSnapshotSource | null,
): void => {
  failureSnapshot = source;
};

/**
 * The snapshot for one failure line; a snapshot that itself fails says so instead of hiding the
 * failure it was meant to describe.
 *
 * @returns `{ snapshot }`, `{ snapshotError }` when the source threw, or nothing without a source.
 */
const takeFailureSnapshot = (): Record<string, unknown> | undefined => {
  if (!failureSnapshot) return undefined;
  try {
    return { snapshot: failureSnapshot() };
  } catch (error) {
    return { snapshotError: serializeError(error) };
  }
};

/** True when running in a browser. */
const IS_BROWSER = typeof window !== "undefined";

/** Default server sink: stdout for debug/info, stderr for warn/error. */
const serverSink: LogSink = (level, line) => {
  const stream =
    level === "warn" || level === "error" ? process.stderr : process.stdout;
  stream.write(`${line}\n`);
};

/** Sink in use; see {@link setLogSink}. */
let activeSink: LogSink = serverSink;

/**
 * Replaces the server sink (tests capture lines with it).
 *
 * @param sink - The new sink, or `null` to restore stdout/stderr.
 */
export const setLogSink = (sink: LogSink | null): void => {
  activeSink = sink ?? serverSink;
};

/**
 * Builds one JSON line.
 *
 * @param level - Severity.
 * @param message - Short event name.
 * @param fields - Bound and call fields, call fields winning.
 * @param error - Optional thrown value.
 * @returns The line, without a trailing newline.
 */
export const formatLogLine = (
  level: LogLevel,
  message: string,
  fields: LogFields,
  error?: unknown,
): string =>
  JSON.stringify({
    time: new Date().toISOString(),
    level,
    msg: message,
    ...fields,
    ...(error === undefined ? {} : { error: serializeError(error) }),
  });

/**
 * Creates a logger bound to `boundFields`.
 *
 * @param boundFields - Fields added to every line.
 * @returns The logger.
 */
export const createLogger = (boundFields: LogFields = {}): Logger => {
  const write = (
    level: LogLevel,
    message: string,
    fields: LogFields = {},
    error?: unknown,
  ) => {
    const merged = { ...boundFields, ...fields };
    if (IS_BROWSER) {
      if (level === "error")
        console.error(
          message,
          merged,
          error ?? "",
          takeFailureSnapshot() ?? "",
        );
      if (level === "warn") console.warn(message, merged, error ?? "");
      return;
    }
    activeSink(level, formatLogLine(level, message, merged, error));
  };
  return {
    debug: (message, fields) => write("debug", message, fields),
    info: (message, fields) => write("info", message, fields),
    warn: (message, fields, error) => write("warn", message, fields, error),
    error: (message, fields, error) => write("error", message, fields, error),
    child: (fields) => createLogger({ ...boundFields, ...fields }),
  };
};

/** The application logger. */
export const logger: Logger = createLogger();
