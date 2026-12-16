/**
 * Body guards: the JSON shape scan and parse run before any schema, so a huge or deeply nested body
 * gets 413/422 instead of crashing or stalling the server. Breaks if the scan miscounts (strings with
 * brackets) or lets a too-deep document through.
 */
import { ApiError } from "@/server/http/errors";
import { assertJsonShape, parseJsonBody } from "@/server/http/body";

const LIMITS = { maxDepth: 4, maxNodes: 10 };

const codeOf = (action: () => unknown): string | null => {
  try {
    action();
    return null;
  } catch (error) {
    return error instanceof ApiError
      ? `${error.status} ${error.code}`
      : "other";
  }
};

describe("JSON body guards", () => {
  it("accepts a body within the limits", () => {
    expect(parseJsonBody(Buffer.from('{"a":[1,2,{"b":"x"}]}'), LIMITS)).toEqual(
      { a: [1, 2, { b: "x" }] },
    );
  });

  it("refuses nesting deeper than the limit before parsing", () => {
    expect(codeOf(() => assertJsonShape("[[[[[1]]]]]", LIMITS))).toBe(
      "422 PAYLOAD_TOO_COMPLEX",
    );
  });

  it("refuses more values than allowed", () => {
    expect(codeOf(() => assertJsonShape(`[${"1,".repeat(20)}1]`, LIMITS))).toBe(
      "422 PAYLOAD_TOO_COMPLEX",
    );
  });

  it("ignores brackets and escaped quotes inside strings", () => {
    expect(
      codeOf(() => assertJsonShape('{"a":"[[[[[[\\"]]]]"}', LIMITS)),
    ).toBeNull();
  });

  it("answers 400 for malformed JSON", () => {
    expect(codeOf(() => parseJsonBody(Buffer.from("{oops"), LIMITS))).toBe(
      "400 MALFORMED_JSON",
    );
  });

  it("treats an empty body as no body", () => {
    expect(parseJsonBody(Buffer.alloc(0), LIMITS)).toBeUndefined();
  });
});
