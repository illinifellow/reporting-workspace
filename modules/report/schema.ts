/**
 * The report document schema, shared by the editor and the server.
 *
 * A report is ProseMirror JSON. This module names what it may hold — node and mark types, their
 * attributes, what may contain what, the limits and the Latin-only character set — and checks a
 * document against it. The editor builds its TipTap schema from the same lists; the server runs
 * {@link inspectDocument} on every saved version and every prefill, so a document the editor can
 * produce always passes and anything else is refused with the rule it broke.
 *
 * Structure:
 * - `doc`: one or more blocks (`paragraph`, `heading`, `bulletList`, `orderedList`, `keyImage`);
 * - `paragraph`, `heading`, `caption`: inline content (`text`, `hardBreak`);
 * - `bulletList`, `orderedList`: one or more `listItem`;
 * - `listItem`: a `paragraph`, then paragraphs or nested lists;
 * - `keyImage`: exactly one `caption`; `attrs.id` is the key image's UUID.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawSchemaConfig from "@/modules/report/schema.yaml";

/** Validated `schema.yaml`. */
export const DOCUMENT_CONFIG = parseConfig(
  z
    .object({
      limits: z
        .object({
          maxNodes: z.number().int().positive(),
          maxTextLength: z.number().int().positive(),
          maxKeyImages: z.number().int().nonnegative(),
          maxCaptionLength: z.number().int().positive(),
        })
        .strict(),
      headingLevels: z.array(z.number().int().min(1).max(6)).min(1),
      extraCharacters: z.string(),
      substitutes: z.record(z.string().length(1), z.string().max(1)),
    })
    .strict(),
  rawSchemaConfig,
  "modules/report/schema.yaml",
);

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

/** One node type. */
export type NodeType = (typeof NODE_TYPES)[number];

/** Mark types text may carry. */
export const MARK_TYPES = ["bold", "italic", "underline"] as const;

/** One mark type. */
export type MarkType = (typeof MARK_TYPES)[number];

/** One document node. */
export interface DocumentNode {
  type: NodeType;
  attrs?: Record<string, unknown>;
  content?: DocumentNode[];
  text?: string;
  marks?: { type: MarkType }[];
}

/** Block nodes a document or a list item may hold. */
const BLOCKS: readonly NodeType[] = [
  "paragraph",
  "heading",
  "bulletList",
  "orderedList",
  "keyImage",
];

/** Inline nodes. */
const INLINES: readonly NodeType[] = ["text", "hardBreak"];

/** Children each container type accepts, and how many (`min`, `max`; `null` for no bound). */
const CONTENT_RULES: Partial<
  Record<
    NodeType,
    { allowed: readonly NodeType[]; min: number; max: number | null }
  >
> = {
  doc: { allowed: BLOCKS, min: 1, max: null },
  paragraph: { allowed: INLINES, min: 0, max: null },
  heading: { allowed: INLINES, min: 0, max: null },
  caption: { allowed: INLINES, min: 0, max: null },
  bulletList: { allowed: ["listItem"], min: 1, max: null },
  orderedList: { allowed: ["listItem"], min: 1, max: null },
  listItem: {
    allowed: ["paragraph", "bulletList", "orderedList"],
    min: 1,
    max: null,
  },
  keyImage: { allowed: ["caption"], min: 1, max: 1 },
};

/** Attribute schemas per node type; a type absent here takes no attributes. */
const ATTRIBUTE_SCHEMAS: Partial<Record<NodeType, z.ZodType>> = {
  heading: z
    .object({
      level: z
        .number()
        .int()
        .refine((level) => DOCUMENT_CONFIG.headingLevels.includes(level)),
    })
    .strict(),
  orderedList: z
    .object({
      start: z.number().int().min(1).max(1000),
      type: z.string().max(4).nullable().optional(),
    })
    .strict(),
  keyImage: z.object({ id: z.uuid() }).strict(),
};

/** Shape of one node, recursive (types, keys, marks); structure is checked by the walk. */
const NODE_SHAPE: z.ZodType<DocumentNode> = z.lazy(() =>
  z
    .object({
      type: z.enum(NODE_TYPES),
      attrs: z.record(z.string(), z.unknown()).optional(),
      content: z.array(NODE_SHAPE).optional(),
      text: z.string().min(1).optional(),
      marks: z
        .array(z.object({ type: z.enum(MARK_TYPES) }).strict())
        .max(MARK_TYPES.length)
        .optional(),
    })
    .strict(),
);

/** Codes of a refused document. */
export type DocumentProblemCode =
  "INVALID_DOCUMENT" | "NON_LATIN_TEXT" | "UNKNOWN_KEY_IMAGE";

/** Why a document is refused. */
export interface DocumentProblem {
  code: DocumentProblemCode;
  message: string;
  /** Dotted path of the offending node or value (`content.3.content.0.text`). */
  path: string;
  /** Zod issues when the shape itself is wrong. */
  issues?: z.core.$ZodIssue[];
}

/** What an accepted document yields. */
export interface InspectedDocument {
  document: DocumentNode;
  plainText: string;
  keyImageIds: string[];
  words: number;
}

/**
 * Builds the tester of allowed characters: printable ASCII, tab, newline and the configured extras.
 *
 * @param extras - Extra characters.
 * @returns A tester of one character.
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

/**
 * Tells whether one character may appear in a report.
 *
 * @param character - One character (one code point).
 * @returns True for printable ASCII, tab, newline or a configured extra.
 */
export const isAllowedCharacter = buildCharacterTest(
  DOCUMENT_CONFIG.extraCharacters,
);

/**
 * Tells whether a text holds only allowed characters.
 *
 * @param text - Text.
 * @returns True when every character is allowed.
 */
export const isLatinText = (text: string): boolean =>
  [...text].every(isAllowedCharacter);

/** Typographic look-alikes kept as their Latin meaning instead of being dropped. */
export const SUBSTITUTES: Readonly<Record<string, string>> =
  DOCUMENT_CONFIG.substitutes;

/**
 * Keeps the allowed characters of a text (the editor's input and paste filter).
 *
 * Non-breaking and thin spaces become spaces, a left single quote an apostrophe; everything else
 * outside the set is dropped.
 *
 * @param text - Typed or pasted text.
 * @returns The kept text and whether anything was dropped.
 */
export const filterLatin = (
  text: string,
): { text: string; rejected: boolean } => {
  let rejected = false;
  let kept = "";
  for (const character of text) {
    const substitute = SUBSTITUTES[character];
    if (substitute !== undefined) kept += substitute;
    else if (isAllowedCharacter(character)) kept += character;
    else rejected = true;
  }
  return { text: kept, rejected };
};

/** Block types whose text ends a line of the plain text. */
const LINE_TYPES = new Set<NodeType>([
  "paragraph",
  "heading",
  "listItem",
  "caption",
]);

/**
 * Checks a document against the schema and derives its plain text, key image ids and word count.
 *
 * @param input - The document as received (any JSON).
 * @param knownKeyImageIds - Key image ids that may be referenced, or `null` to skip that check.
 * @returns `{ ok: true, value }` with the derived values, or `{ ok: false, problem }` naming the
 *   first broken rule: `INVALID_DOCUMENT` (shape, nesting, attributes, limits), `NON_LATIN_TEXT`, or
 *   `UNKNOWN_KEY_IMAGE`.
 */
export const inspectDocument = (
  input: unknown,
  knownKeyImageIds: ReadonlySet<string> | null,
):
  | { ok: true; value: InspectedDocument }
  | { ok: false; problem: DocumentProblem } => {
  const parsed = NODE_SHAPE.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      problem: {
        code: "INVALID_DOCUMENT",
        message: "Document breaks the document schema",
        path: "",
        issues: parsed.error.issues,
      },
    };
  if (parsed.data.type !== "doc")
    return {
      ok: false,
      problem: {
        code: "INVALID_DOCUMENT",
        message: "The root must be a doc node",
        path: "",
      },
    };
  const { maxNodes, maxTextLength, maxKeyImages, maxCaptionLength } =
    DOCUMENT_CONFIG.limits;
  let nodes = 0;
  let textLength = 0;
  const keyImageIds: string[] = [];
  const seenKeyImageIds = new Set<string>();
  const lines: string[] = [];
  let line = "";
  const fail = (
    code: DocumentProblemCode,
    message: string,
    path: string,
  ): never => {
    throw { code, message, path } satisfies DocumentProblem;
  };
  const visit = (node: DocumentNode, path: string) => {
    nodes += 1;
    if (nodes > maxNodes)
      fail("INVALID_DOCUMENT", "Document has too many nodes", path);
    const attributeSchema = ATTRIBUTE_SCHEMAS[node.type];
    if (node.attrs !== undefined || attributeSchema) {
      const attributes = (attributeSchema ?? z.object({}).strict()).safeParse(
        node.attrs ?? {},
      );
      if (!attributes.success)
        fail(
          "INVALID_DOCUMENT",
          `Attributes of ${node.type} are invalid`,
          `${path}.attrs`,
        );
    }
    if (node.type !== "text" && node.marks)
      fail("INVALID_DOCUMENT", `${node.type} cannot carry marks`, path);
    if (node.type === "text") {
      const text = node.text ?? "";
      if (!text) fail("INVALID_DOCUMENT", "Text node without text", path);
      if (node.content)
        fail("INVALID_DOCUMENT", "Text node with content", path);
      if (!isLatinText(text))
        fail(
          "NON_LATIN_TEXT",
          "Text holds characters outside the allowed set",
          `${path}.text`,
        );
      textLength += text.length;
      if (textLength > maxTextLength)
        fail("INVALID_DOCUMENT", "Document text is too long", path);
      line += text;
      return;
    }
    if (node.text !== undefined)
      fail("INVALID_DOCUMENT", `${node.type} cannot carry text`, path);
    const rule = CONTENT_RULES[node.type];
    const children = node.content ?? [];
    if (!rule && children.length)
      fail("INVALID_DOCUMENT", `${node.type} cannot hold content`, path);
    if (rule) {
      if (children.length < rule.min)
        fail("INVALID_DOCUMENT", `${node.type} is missing content`, path);
      if (rule.max !== null && children.length > rule.max)
        fail("INVALID_DOCUMENT", `${node.type} holds too much content`, path);
      children.forEach((child, index) => {
        if (!rule.allowed.includes(child.type))
          fail(
            "INVALID_DOCUMENT",
            `${node.type} cannot hold ${child.type}`,
            `${path}.content.${index}`,
          );
      });
      if (node.type === "listItem" && children[0].type !== "paragraph")
        fail("INVALID_DOCUMENT", "A list item starts with a paragraph", path);
    }
    if (node.type === "hardBreak") line += "\n";
    if (node.type === "keyImage") {
      const id = String(node.attrs?.id);
      if (seenKeyImageIds.has(id))
        fail("INVALID_DOCUMENT", "A key image appears twice", path);
      seenKeyImageIds.add(id);
      keyImageIds.push(id);
      if (keyImageIds.length > maxKeyImages)
        fail("INVALID_DOCUMENT", "Document has too many key images", path);
      if (knownKeyImageIds && !knownKeyImageIds.has(id))
        fail(
          "UNKNOWN_KEY_IMAGE",
          "Key image is unknown for this case",
          `${path}.attrs.id`,
        );
    }
    const before = textLength;
    children.forEach((child, index) =>
      visit(child, `${path ? `${path}.` : ""}content.${index}`),
    );
    if (node.type === "caption" && textLength - before > maxCaptionLength)
      fail("INVALID_DOCUMENT", "Caption is too long", path);
    if (LINE_TYPES.has(node.type)) {
      lines.push(line);
      line = "";
    }
  };
  try {
    visit(parsed.data, "");
  } catch (problem) {
    if (problem && typeof problem === "object" && "code" in problem)
      return { ok: false, problem: problem as DocumentProblem };
    throw problem;
  }
  const plainText = lines.join("\n").trim();
  return {
    ok: true,
    value: {
      document: parsed.data,
      plainText,
      keyImageIds,
      words: plainText ? plainText.split(/\s+/).length : 0,
    },
  };
};

/**
 * Key image ids referenced by a document (no validation).
 *
 * @param document - A document.
 * @returns Ids in document order.
 */
export const collectKeyImageIds = (document: unknown): string[] => {
  const ids: string[] = [];
  const visit = (node: DocumentNode) => {
    if (node.type === "keyImage" && typeof node.attrs?.id === "string")
      ids.push(node.attrs.id);
    node.content?.forEach(visit);
  };
  if (document && typeof document === "object") visit(document as DocumentNode);
  return ids;
};
