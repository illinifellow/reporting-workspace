/**
 * Server-side check of a report document (ProseMirror JSON) and what is derived from it.
 *
 * STUB SCOPE: the editor (TipTap) arrives with the report step. Until then this whitelist mirrors the
 * planned editor schema — node types `doc`, `paragraph`, `heading`, `text`, `bulletList`,
 * `orderedList`, `listItem`, `hardBreak`, `keyImage`, `caption`; marks `bold`, `italic`, `underline` —
 * and enforces the limits that already matter (node count, text length, key image count, Latin-only
 * text, key images known for the case). When the editor lands, its schema replaces the whitelist here
 * and the nesting rules (what may contain what) are added.
 *
 * Derived values, computed at insert: plain text (search, conclusion, laterality), the SHA-256 of the
 * canonical document (offline sign compares it), and the version stats.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { ERROR_CODES } from "@/modules/error/codes";
import { SERVER_CONFIG } from "@/server/config";
import { ApiError } from "@/server/http/errors";
import { toIssues } from "@/server/http/route";

/** Node types the document may hold. */
export const NODE_TYPES = [
  "doc",
  "paragraph",
  "heading",
  "text",
  "bulletList",
  "orderedList",
  "listItem",
  "hardBreak",
  "keyImage",
  "caption",
] as const;

/** Mark types text may carry. */
export const MARK_TYPES = ["bold", "italic", "underline"] as const;

/** One document node. */
export interface DocumentNode {
  type: (typeof NODE_TYPES)[number];
  attrs?: Record<string, unknown>;
  content?: DocumentNode[];
  text?: string;
  marks?: { type: (typeof MARK_TYPES)[number] }[];
}

/** Attribute schemas per node type; a type absent here takes no attributes. */
const ATTRIBUTE_SCHEMAS: Partial<Record<DocumentNode["type"], z.ZodType>> = {
  heading: z
    .object({ level: z.union([z.literal(1), z.literal(2), z.literal(3)]) })
    .strict(),
  orderedList: z.object({ start: z.number().int().min(1).max(1000) }).strict(),
  keyImage: z.object({ id: z.uuid() }).strict(),
};

/** Schema of one node, recursive. */
const NODE_SCHEMA: z.ZodType<DocumentNode> = z.lazy(() =>
  z
    .object({
      type: z.enum(NODE_TYPES),
      attrs: z.record(z.string(), z.unknown()).optional(),
      content: z.array(NODE_SCHEMA).optional(),
      text: z.string().min(1).optional(),
      marks: z
        .array(z.object({ type: z.enum(MARK_TYPES) }).strict())
        .max(3)
        .optional(),
    })
    .strict(),
);

/** Schema of a whole document: a `doc` node at the root. */
export const DOCUMENT_SCHEMA = NODE_SCHEMA.refine(
  (node) => node.type === "doc",
  {
    message: "root must be a doc node",
  },
);

/** What a checked document yields. */
export interface CheckedDocument {
  plainText: string;
  keyImageIds: string[];
  words: number;
  hash: string;
}

/**
 * Builds the set of allowed characters: printable ASCII, tab, newline and the configured extras.
 *
 * @param extras - Extra characters from config.
 * @returns A tester for one character.
 */
const buildCharacterTest = (
  extras: string,
): ((character: string) => boolean) => {
  const extraSet = new Set([...extras]);
  return (character) => {
    const code = character.codePointAt(0) ?? 0;
    return (
      (code >= 0x20 && code <= 0x7e) ||
      code === 0x09 ||
      code === 0x0a ||
      extraSet.has(character)
    );
  };
};

const isAllowedCharacter = buildCharacterTest(
  SERVER_CONFIG.report.extraCharacters,
);

/**
 * Tells whether a text holds only allowed characters.
 *
 * @param text - Text.
 * @returns True when every character is printable ASCII or a configured extra.
 */
export const isLatinText = (text: string): boolean =>
  [...text].every(isAllowedCharacter);

/**
 * Serializes a value with object keys sorted, so equal documents hash equally.
 *
 * @param value - JSON value.
 * @returns Canonical JSON text.
 */
export const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`,
      )
      .join(",")}}`;
  return JSON.stringify(value);
};

/** Block types whose text ends with a line break in the plain text. */
const BLOCK_TYPES = new Set<DocumentNode["type"]>([
  "paragraph",
  "heading",
  "listItem",
  "caption",
]);

/**
 * Checks a document and derives its plain text, key image ids, word count and hash.
 *
 * @param input - The document as received.
 * @param knownKeyImageIds - Ids of the case's key images, or `null` to skip the reference check.
 * @returns The derived values.
 * @throws ApiError 422 INVALID_DOCUMENT (schema, attributes, limits), NON_LATIN_TEXT, or
 *   UNKNOWN_KEY_IMAGE (a reference outside `knownKeyImageIds`).
 */
export const checkDocument = (
  input: unknown,
  knownKeyImageIds: ReadonlySet<string> | null,
): CheckedDocument => {
  const parsed = DOCUMENT_SCHEMA.safeParse(input);
  if (!parsed.success)
    throw new ApiError(
      422,
      ERROR_CODES.INVALID_DOCUMENT,
      "Document breaks the document schema",
      {
        issues: toIssues("body.document", parsed.error),
      },
    );
  const { maxNodes, maxTextLength, maxKeyImages } = SERVER_CONFIG.report;
  let nodes = 0;
  let textLength = 0;
  const keyImageIds: string[] = [];
  const lines: string[] = [];
  let line = "";
  const visit = (node: DocumentNode, path: string) => {
    nodes += 1;
    if (nodes > maxNodes)
      throw new ApiError(
        422,
        ERROR_CODES.INVALID_DOCUMENT,
        "Document has too many nodes",
      );
    const attributeSchema = ATTRIBUTE_SCHEMAS[node.type];
    if (node.attrs !== undefined || attributeSchema) {
      const attributes = (attributeSchema ?? z.object({}).strict()).safeParse(
        node.attrs ?? {},
      );
      if (!attributes.success)
        throw new ApiError(
          422,
          ERROR_CODES.INVALID_DOCUMENT,
          `Attributes of ${node.type} are invalid`,
          {
            issues: toIssues(`${path}.attrs`, attributes.error),
          },
        );
    }
    if (node.type === "text") {
      const text = node.text ?? "";
      if (!text)
        throw new ApiError(
          422,
          ERROR_CODES.INVALID_DOCUMENT,
          "Text node without text",
        );
      if (!isLatinText(text))
        throw new ApiError(
          422,
          ERROR_CODES.NON_LATIN_TEXT,
          "Text holds characters outside the allowed set",
          {
            issues: [{ path: `${path}.text`, code: "non_latin" }],
          },
        );
      textLength += text.length;
      if (textLength > maxTextLength)
        throw new ApiError(
          422,
          ERROR_CODES.INVALID_DOCUMENT,
          "Document text is too long",
        );
      line += text;
    } else if (node.text !== undefined) {
      throw new ApiError(
        422,
        ERROR_CODES.INVALID_DOCUMENT,
        `${node.type} cannot carry text`,
      );
    }
    if (node.type === "hardBreak") line += "\n";
    if (node.type === "keyImage") {
      const id = String(node.attrs?.id);
      keyImageIds.push(id);
      if (keyImageIds.length > maxKeyImages)
        throw new ApiError(
          422,
          ERROR_CODES.INVALID_DOCUMENT,
          "Document has too many key images",
        );
      if (knownKeyImageIds && !knownKeyImageIds.has(id))
        throw new ApiError(
          422,
          ERROR_CODES.UNKNOWN_KEY_IMAGE,
          "Key image is unknown for this case",
          {
            issues: [{ path: `${path}.attrs.id`, code: "unknown_key_image" }],
          },
        );
    }
    node.content?.forEach((child, index) =>
      visit(child, `${path}.content.${index}`),
    );
    if (BLOCK_TYPES.has(node.type)) {
      lines.push(line);
      line = "";
    }
  };
  visit(parsed.data, "body.document");
  const plainText = lines.join("\n").trim();
  return {
    plainText,
    keyImageIds,
    words: plainText ? plainText.split(/\s+/).length : 0,
    hash: createHash("sha256").update(canonicalJson(parsed.data)).digest("hex"),
  };
};

/** Stats stored with a version. */
export interface VersionStats {
  words: number;
  charsDelta: number;
  keyImagesAdded: number;
  keyImagesRemoved: number;
}

/**
 * Stats of a version against the one it follows.
 *
 * @param current - The new version's checked document.
 * @param previous - The previous version's plain text and key image ids, or `null` for the first.
 * @returns Word count, character delta and key images added and removed.
 */
export const versionStats = (
  current: CheckedDocument,
  previous: { plainText: string; keyImageIds: string[] } | null,
): VersionStats => {
  const before = new Set(previous?.keyImageIds ?? []);
  const after = new Set(current.keyImageIds);
  return {
    words: current.words,
    charsDelta: current.plainText.length - (previous?.plainText.length ?? 0),
    keyImagesAdded: [...after].filter((id) => !before.has(id)).length,
    keyImagesRemoved: [...before].filter((id) => !after.has(id)).length,
  };
};

/**
 * Key image ids referenced by a stored document (no validation: stored documents were checked).
 *
 * @param document - A stored document.
 * @returns Ids in document order.
 */
export const collectKeyImageIds = (document: unknown): string[] => {
  const ids: string[] = [];
  const visit = (node: DocumentNode) => {
    if (node.type === "keyImage" && typeof node.attrs?.id === "string")
      ids.push(node.attrs.id);
    node.content?.forEach(visit);
  };
  visit(document as DocumentNode);
  return ids;
};
