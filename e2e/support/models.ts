/**
 * @file Deterministic stand-ins for the routes backed by a language model, installed on every
 * browser context of the suite, so a run never depends on a model's wording or spends its quota.
 *
 * - `POST …/report/review` answers one remark on the first sentence that occurs once in the
 *   reviewed version: the problem `REVIEW_PROBLEM`, the replacement the sentence plus `(reviewed)`.
 * - `POST …/report/conclusion` keeps the server's version history true: it reads the base version,
 *   puts `CONCLUSION_TEXT` under the Conclusion heading (replacing what was there, or adding the
 *   section at the end) and saves that through the ordinary version route, then answers in the
 *   conclusion route's shape.
 * - `POST /api/voice/plan` answers what the test scripted with `ModelStandIns.planNext` (in order,
 *   one answer per call), else an empty plan (nothing understood).
 */
import { randomUUID } from "node:crypto";
import type { BrowserContext, Route } from "@playwright/test";
import { E2E_CONFIG } from "@/e2e/config";
import { getOrRetry } from "@/e2e/support/api";

/** How long a stand-in's own call to the server may take. */
const TIMEOUT = { timeout: E2E_CONFIG.timeouts.navigation };

/** The conclusion the stand-in writes. */
export const CONCLUSION_TEXT =
  "No acute abnormality. Degenerative changes as described in the findings.";

/** The problem every stand-in review remark names. */
export const REVIEW_PROBLEM = "Please re-read this sentence.";

/** Title of the section a conclusion replaces (server config `llm.conclusion.title`). */
const CONCLUSION_TITLE = "Conclusion";

/** A report document node (ProseMirror JSON). */
interface DocNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
}

/** A planned voice step as `/api/voice/plan` answers it. */
export interface PlannedStep {
  commandId: string;
  args: Record<string, unknown>;
}

/** One answer of the voice planner. */
export interface PlanAnswer {
  steps: PlannedStep[];
  question?: {
    text: string;
    choices: { label: string; steps: PlannedStep[] }[];
  };
}

/** The stand-ins of one context: what the next plan calls answer. */
export interface ModelStandIns {
  /**
   * Queues the planner's next answer.
   *
   * @param answer - Steps, and a question with choices when the request is ambiguous.
   */
  planNext: (answer: PlanAnswer) => void;
}

const textOf = (node: DocNode): string =>
  node.text ?? (node.content ?? []).map(textOf).join("");

const isHeading = (node: DocNode, title?: string): boolean =>
  node.type === "heading" &&
  Number(node.attrs?.level) === 2 &&
  (title === undefined ||
    textOf(node).trim().toLowerCase() === title.toLowerCase());

/**
 * The document with `CONCLUSION_TEXT` as its Conclusion section.
 *
 * @param document - The base version's document.
 * @returns The new document.
 */
const withConclusion = (document: DocNode): DocNode => {
  const nodes = [...(document.content ?? [])];
  const paragraph: DocNode = {
    type: "paragraph",
    content: [{ type: "text", text: CONCLUSION_TEXT }],
  };
  const start = nodes.findIndex((node) => isHeading(node, CONCLUSION_TITLE));
  if (start < 0)
    return {
      ...document,
      content: [
        ...nodes,
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: CONCLUSION_TITLE }],
        },
        paragraph,
      ],
    };
  const next = nodes.findIndex(
    (node, index) => index > start && isHeading(node),
  );
  const end = next < 0 ? nodes.length : next;
  return {
    ...document,
    content: [...nodes.slice(0, start + 1), paragraph, ...nodes.slice(end)],
  };
};

/**
 * The first sentence that occurs exactly once in the document's text.
 *
 * @param document - The reviewed document.
 * @returns The sentence, or `null` when none qualifies.
 */
const uniqueSentence = (document: DocNode): string | null => {
  const paragraphs = (document.content ?? [])
    .filter((node) => node.type === "paragraph")
    .map(textOf);
  const all = paragraphs.join("\n");
  for (const paragraph of paragraphs)
    for (const sentence of paragraph.match(/[^.]{12,200}\./g) ?? []) {
      const quote = sentence.trim();
      if (all.split(quote).length === 2) return quote;
    }
  return null;
};

/**
 * Installs the stand-ins on a context.
 *
 * @param context - The browser context.
 * @returns The handle for scripting the planner.
 */
export const installModelStandIns = async (
  context: BrowserContext,
): Promise<ModelStandIns> => {
  const plans: PlanAnswer[] = [];
  const request = context.request;
  const versionDocument = async (
    caseId: string,
    seq: number,
  ): Promise<DocNode> => {
    const response = await getOrRetry(
      request,
      `/api/cases/${caseId}/report/versions/${seq}`,
    );
    const body = (await response.json()) as { document: DocNode };
    return body.document;
  };
  const caseIdOf = (route: Route): string =>
    new URL(route.request().url()).pathname.split("/")[3];
  await context.route("**/api/cases/*/report/review", async (route) => {
    const { baseSeq } = route.request().postDataJSON() as { baseSeq: number };
    const quote = uniqueSentence(
      await versionDocument(caseIdOf(route), baseSeq),
    );
    await route.fulfill({
      status: 200,
      json: {
        seq: baseSeq,
        suggestions: quote
          ? [
              {
                kind: "fix",
                quote,
                problem: REVIEW_PROBLEM,
                replacement: `${quote} (reviewed)`,
              },
            ]
          : [],
        provider: "fake",
        model: "e2e",
      },
    });
  });
  await context.route("**/api/cases/*/report/conclusion", async (route) => {
    const caseId = caseIdOf(route);
    const { baseSeq, epoch } = route.request().postDataJSON() as {
      baseSeq: number;
      epoch?: number;
    };
    const document = withConclusion(await versionDocument(caseId, baseSeq));
    const datasetEpoch =
      epoch ??
      (
        (await (await getOrRetry(request, "/api/cases?limit=1")).json()) as {
          datasetEpoch: number;
        }
      ).datasetEpoch;
    const saved = await request.post(`/api/cases/${caseId}/report/versions`, {
      ...TIMEOUT,
      headers: {
        origin: new URL(route.request().url()).origin,
        "idempotency-key": randomUUID(),
      },
      data: { baseSeq, epoch: datasetEpoch, kind: "edit", document },
    });
    if (saved.status() !== 201) {
      await route.fulfill({ response: saved });
      return;
    }
    const body = (await saved.json()) as {
      version: Record<string, unknown>;
      status: string;
    };
    await route.fulfill({
      status: 201,
      json: {
        version: { ...body.version, kind: "conclusion", document },
        status: body.status,
        provider: "fake",
        model: "e2e",
      },
    });
  });
  await context.route("**/api/voice/plan", async (route) => {
    const answer = plans.shift() ?? { steps: [] };
    await route.fulfill({
      status: 200,
      json: {
        steps: answer.steps,
        question: answer.question ?? null,
        provider: "fake",
        model: "e2e",
      },
    });
  });
  return { planNext: (answer) => plans.push(answer) };
};
