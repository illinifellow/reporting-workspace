/**
 * Report sections for the language-model features: the text sent without the Conclusion, and the
 * document with its Conclusion replaced or appended.
 *
 * A section starts at a heading of the sign checks' section levels and runs to the next one; the
 * Conclusion is the last section titled as one of the sign checks' impression titles.
 */
import { SIGN_CHECK_CONFIG } from "@/modules/signcheck";
import type { DocumentNode } from "@/server/report/document";

/**
 * Text of a node.
 *
 * @param node - Node.
 * @returns Its text with blocks joined by spaces.
 */
const textOf = (node: DocumentNode): string =>
  node.type === "text"
    ? (node.text ?? "")
    : (node.content ?? []).map(textOf).join(" ");

/**
 * Tells whether a node starts a section.
 *
 * @param node - Top-level node.
 * @returns True for a heading of a section level.
 */
const isSectionHeading = (node: DocumentNode): boolean =>
  node.type === "heading" &&
  SIGN_CHECK_CONFIG.sectionLevels.includes(Number(node.attrs?.level));

/**
 * Top-level index range of the last Conclusion section.
 *
 * @param document - The document.
 * @returns `[headingIndex, endIndex)`, or `null` when there is none.
 */
export const findConclusion = (
  document: DocumentNode,
): [number, number] | null => {
  const titles = new Set(
    SIGN_CHECK_CONFIG.impressionTitles.map((title) => title.toLowerCase()),
  );
  const content = document.content ?? [];
  let found: [number, number] | null = null;
  content.forEach((node, index) => {
    if (!isSectionHeading(node)) return;
    if (found && found[1] === content.length) found[1] = index;
    if (titles.has(textOf(node).trim().replace(/:$/, "").trim().toLowerCase()))
      found = [index, content.length];
  });
  return found;
};

/**
 * The report as plain text, sections as `Title` lines, without the Conclusion section.
 *
 * @param document - The document.
 * @returns Text for the model.
 */
export const textWithoutConclusion = (document: DocumentNode): string => {
  const range = findConclusion(document);
  return (document.content ?? [])
    .filter((_, index) => !range || index < range[0] || index >= range[1])
    .filter((node) => node.type !== "keyImage")
    .map((node) => textOf(node).trim())
    .filter(Boolean)
    .join("\n");
};

/**
 * The document with a new Conclusion: the last Conclusion section's body replaced, or a section
 * appended at the end.
 *
 * @param document - The document.
 * @param text - Conclusion text; blank lines split it into paragraphs.
 * @param title - Heading of an appended section.
 * @returns A new document (the input is not changed).
 */
export const withConclusion = (
  document: DocumentNode,
  text: string,
  title: string,
): DocumentNode => {
  const paragraphs: DocumentNode[] = text
    .split(/\n\s*\n/)
    .map((part) => part.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean)
    .map((part) => ({
      type: "paragraph",
      content: [{ type: "text", text: part }],
    }));
  const content = [...(document.content ?? [])];
  const range = findConclusion(document);
  if (range)
    content.splice(range[0] + 1, range[1] - range[0] - 1, ...paragraphs);
  else
    content.push(
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: title }],
      },
      ...paragraphs,
    );
  return { ...document, content };
};

/**
 * Every text node's text, in document order (captions included).
 *
 * @param node - A node.
 * @returns Texts.
 */
export const textNodes = (node: DocumentNode): string[] =>
  node.type === "text"
    ? [node.text ?? ""]
    : (node.content ?? []).flatMap(textNodes);

/**
 * The report as the review reads it: one line per text block, headings marked `## ` (level 1-2) or
 * `### ` (deeper), bullet items `- `, numbered items `N. `, key images left out. The markers show the
 * layout only; the text after them is the report's own, so a quote taken from a line matches it.
 *
 * @param document - Report document.
 * @returns The marked text.
 */
export const reviewText = (document: DocumentNode): string => {
  const lines: string[] = [];
  const inline = (node: DocumentNode): string =>
    node.type === "text"
      ? (node.text ?? "")
      : node.type === "hardBreak"
        ? "\n"
        : (node.content ?? []).map(inline).join("");
  const visit = (node: DocumentNode, marker: string): void => {
    if (node.type === "keyImage") return;
    if (node.type === "heading") {
      lines.push(
        `${Number(node.attrs?.level) <= 2 ? "##" : "###"} ${inline(node)}`,
      );
      return;
    }
    if (node.type === "paragraph") {
      lines.push(`${marker}${inline(node)}`);
      return;
    }
    if (node.type === "bulletList" || node.type === "orderedList") {
      const start = Number(node.attrs?.start ?? 1);
      (node.content ?? []).forEach((item, index) =>
        (item.content ?? []).forEach((child, childIndex) =>
          visit(
            child,
            childIndex
              ? ""
              : node.type === "bulletList"
                ? "- "
                : `${start + index}. `,
          ),
        ),
      );
      return;
    }
    (node.content ?? []).forEach((child) => visit(child, marker));
  };
  visit(document, "");
  return lines.join("\n");
};
