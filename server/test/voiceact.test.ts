/**
 * The voice planner acting on the screen through the generic steps, with a scripted provider that
 * answers like a model looking at the screen map and the application map. Breaks when a request
 * stops carrying the screen or the application map to the model, a generic step on a control is
 * dropped, or a request reached through navigation loses its later part between rounds.
 *
 * @jest-environment node
 */
import type { Database } from "@/server/db";
import { setLlmProvider, type LlmProvider } from "@/server/llm";
import { useTestDatabase } from "@/server/test/harness";
import { planUtterance, type PlanInput } from "@/server/voice/plan";
import { buildAppMap } from "@/modules/uimap/appmap";

let database: Database;

/** The tools a client offers in these requests. */
const TOOLS: PlanInput["tools"] = [
  { id: "settings.voice", description: "Open the voice settings", args: null },
  {
    id: "ui.activate",
    description: "Press a control on the screen",
    args: { type: "object", properties: { id: { type: "string" } } },
  },
];

/**
 * A request on a screen.
 *
 * @param controls - Ids of the controls on screen.
 * @param utterance - What was said.
 * @returns The request.
 */
const requestOn = (controls: string[], utterance: string): PlanInput => ({
  utterance,
  mode: "command",
  tools: TOOLS,
  context: {
    ui: { controls: controls.map((id) => ({ id })), regions: [], seams: [] },
    app: buildAppMap(),
  },
  done: [],
});

/**
 * A provider that does what a person would: press the control when it is on screen, else open
 * its place from the application map and leave the rest for the next round.
 */
const screenReader: LlmProvider & { seen: unknown[] } = {
  name: "fake",
  seen: [],
  complete: async (request) => {
    const raw = request.user.match(/<request>\n?([\s\S]*?)\n?<\/request>/)?.[1];
    const input = JSON.parse(raw ?? "{}") as PlanInput & {
      context: { ui: { controls: { id: string }[] }; app: string[] };
    };
    screenReader.seen.push(input.context);
    const control = input.context.ui.controls.find((candidate) =>
      /test microphone/i.test(candidate.id),
    );
    if (control)
      return {
        model: "scripted",
        answer: {
          steps: [
            {
              commandId: "ui.activate",
              args: JSON.stringify({ id: control.id }),
            },
          ],
          rest: "",
          question: { text: "", choices: [] },
        },
      };
    const place = input.context.app.find((entry) =>
      /^Settings › Voice = /.test(entry),
    );
    return {
      model: "scripted",
      answer: {
        steps: place ? [{ commandId: place.split("= ")[1], args: "{}" }] : [],
        rest: place ? input.utterance : "",
        question: { text: "", choices: [] },
      },
    };
  },
};

beforeAll(async () => {
  database = await useTestDatabase();
  setLlmProvider(screenReader);
});

afterAll(() => setLlmProvider(null));

describe("voice acting on the screen", () => {
  /** A control off screen: the first round opens its place and keeps the request for the next. */
  it("opens the place of a control that is not on screen and keeps the rest", async () => {
    const first = await planUtterance(
      database,
      requestOn(["rail/button/Settings"], "test my microphone"),
      new Date(),
    );
    expect(first.steps).toEqual([{ commandId: "settings.voice", args: {} }]);
    expect(first.rest).toBe("test my microphone");
    // The next round, on the fresh screen, presses the control the place now shows.
    const second = await planUtterance(
      database,
      requestOn(
        ["settings/button/Test microphone", "settings/combobox/Microphone"],
        first.rest,
      ),
      new Date(),
    );
    expect(second.steps).toEqual([
      {
        commandId: "ui.activate",
        args: { id: "settings/button/Test microphone" },
      },
    ]);
    expect(second.rest).toBe("");
  });

  /** The model sees both maps, so it can find a way to anything a pointer reaches. */
  it("carries the screen map and the application map to the model", () => {
    const context = screenReader.seen[0] as {
      ui: { controls: unknown[] };
      app: string[];
    };
    expect(context.ui.controls.length).toBe(1);
    expect(context.app).toContain("Settings › Voice = settings.voice");
  });
});
