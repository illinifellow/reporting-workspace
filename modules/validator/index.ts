/**
 * The report validator on the client: the sign checks the server enforces (blocking: Sign is refused
 * while one fails) and our own warnings (never blocking).
 *
 * Blocking rules are the shared `modules/signcheck` rules, the same code the server runs on sign, so
 * the editor shows them before Sign is pressed. Warnings (`config.yaml`): a key image with an empty
 * caption; a key image (or a run of images placed together) with no text paragraph right before or
 * after it. Pure code.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import type { DocumentNode } from "@/modules/report/schema";
import {
  runSignChecks,
  type SignCheckIssue,
  type SignCheckNode,
} from "@/modules/signcheck";
import rawConfig from "@/modules/validator/config.yaml";

/** Validated `config.yaml`. */
export const VALIDATOR_CONFIG = parseConfig(
  z
    .object({
      warnings: z
        .object({ captionEmpty: z.boolean(), imageWithoutText: z.boolean() })
        .strict(),
    })
    .strict(),
  rawConfig,
  "modules/validator/config.yaml",
);

/** A warning's code. */
export type ValidatorWarningCode = keyof typeof VALIDATOR_CONFIG.warnings;

/** One warning. */
export interface ValidatorWarning {
  /** `<code>:<blockIndex>`. */
  id: string;
  code: ValidatorWarningCode;
  /** Index of the key image among the document's top-level nodes. */
  blockIndex: number;
}

/** What the validator found. */
export interface ValidationResult {
  /** Failed sign checks: Sign is refused while any remains. */
  errors: SignCheckIssue[];
  warnings: ValidatorWarning[];
}

/**
 * Inline text of a node.
 *
 * @param node - Node.
 * @returns Its text.
 */
const textOf = (node: DocumentNode): string =>
  node.text ?? (node.content ?? []).map(textOf).join("");

/**
 * Whether a top-level node holds readable text (a paragraph or list with words).
 *
 * @param node - Node, or `undefined` past the ends.
 * @returns True for a non-empty text block.
 */
const holdsText = (node: DocumentNode | undefined): boolean =>
  Boolean(
    node &&
    node.type !== "keyImage" &&
    node.type !== "heading" &&
    textOf(node).trim(),
  );

/**
 * The nearest node beside a key image, past a run of key images and empty paragraphs (images placed
 * together share the text around the group).
 *
 * @param nodes - Top-level nodes.
 * @param index - The image's index.
 * @param direction - `-1` before, `1` after.
 * @returns The node, or `undefined` past the document's end.
 */
const nearestBeside = (
  nodes: DocumentNode[],
  index: number,
  direction: -1 | 1,
): DocumentNode | undefined => {
  let cursor = index + direction;
  while (
    nodes[cursor] &&
    (nodes[cursor].type === "keyImage" ||
      (nodes[cursor].type === "paragraph" && !textOf(nodes[cursor]).trim()))
  )
    cursor += direction;
  return nodes[cursor];
};

/**
 * Runs the validator.
 *
 * @param document - The report document.
 * @returns The blocking errors and the warnings, in document order.
 */
export const validateReport = (document: DocumentNode): ValidationResult => {
  const errors = runSignChecks(document as SignCheckNode);
  const warnings: ValidatorWarning[] = [];
  const nodes = document.content ?? [];
  nodes.forEach((node, blockIndex) => {
    if (node.type !== "keyImage") return;
    const caption = node.content?.find((child) => child.type === "caption");
    if (
      VALIDATOR_CONFIG.warnings.captionEmpty &&
      !(caption && textOf(caption).trim())
    )
      warnings.push({
        id: `captionEmpty:${blockIndex}`,
        code: "captionEmpty",
        blockIndex,
      });
    if (
      VALIDATOR_CONFIG.warnings.imageWithoutText &&
      !holdsText(nearestBeside(nodes, blockIndex, -1)) &&
      !holdsText(nearestBeside(nodes, blockIndex, 1))
    )
      warnings.push({
        id: `imageWithoutText:${blockIndex}`,
        code: "imageWithoutText",
        blockIndex,
      });
  });
  return { errors, warnings };
};
