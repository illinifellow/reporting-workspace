/**
 * @file Reading a report PDF in a test without a PDF library: its header, its page count and the
 * text its pages draw.
 *
 * The workspace writes its PDFs with the PDF base fonts (Helvetica), whose text is drawn as
 * one-byte character codes, so inflating every content stream and reading the strings of its
 * text operators (`Tj`, `TJ`) gives the words on the page. Kerning numbers inside `TJ` arrays are
 * dropped, so words come back whole. Enough to find a line such as "Signature ID: …"; not a general
 * PDF reader (no font maps, no object streams).
 *
 * What breaks the PDF spec through this file: a PDF whose text is no longer drawn with a base font
 * (embedded fonts encode glyph ids, not characters), which this reader cannot decode.
 */
import { inflateSync } from "node:zlib";

/** What a test checks in a PDF. */
export interface PdfSummary {
  /** The file opens with the PDF signature (`%PDF-`). */
  isPdf: boolean;
  /** Page objects in the file. */
  pages: number;
  /** Text the pages draw, one string per text operator, joined by spaces. */
  text: string;
}

/**
 * The text of the string operands of one content stream's text operators.
 *
 * @param content - A decoded content stream (latin1).
 * @returns The strings, in drawing order.
 */
const textOf = (content: string): string[] => {
  const out: string[] = [];
  // `<hex> Tj`, `(literal) Tj`, `[ … ] TJ`: every string operand inside text objects.
  for (const match of content.matchAll(
    /\[(.*?)\]\s*TJ|(<[0-9a-fA-F\s]*>|\((?:\\.|[^\\)])*\))\s*Tj/gs,
  )) {
    const operands = match[1] ?? match[2] ?? "";
    const strings =
      operands.match(/<[0-9a-fA-F\s]*>|\((?:\\.|[^\\)])*\)/g) ?? [];
    out.push(
      strings
        .map((piece) =>
          piece.startsWith("<")
            ? Buffer.from(
                piece.slice(1, -1).replace(/\s/g, ""),
                "hex",
              ).toString("latin1")
            : piece
                .slice(1, -1)
                .replace(
                  /\\([nrtbf()\\])/g,
                  (_, escaped: string) =>
                    ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" })[
                      escaped
                    ] ?? escaped,
                ),
        )
        .join(""),
    );
  }
  return out;
};

/**
 * Reads a PDF's header, pages and text.
 *
 * @param bytes - The file.
 * @returns What a test checks; `text` is empty when no stream could be inflated.
 */
export const readPdf = (bytes: Buffer): PdfSummary => {
  const raw = bytes.toString("latin1");
  const pieces: string[] = [];
  for (const match of raw.matchAll(/stream\r?\n/g)) {
    const start = (match.index ?? 0) + match[0].length;
    const end = raw.indexOf("endstream", start);
    if (end < 0) continue;
    const body = bytes.subarray(start, end);
    try {
      pieces.push(...textOf(inflateSync(body).toString("latin1")));
    } catch {
      // Not a Flate stream (an image, a font program): holds no page text.
      pieces.push(...textOf(body.toString("latin1")));
    }
  }
  return {
    isPdf: raw.startsWith("%PDF-"),
    pages: (raw.match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length,
    text: pieces.join(" "),
  };
};
