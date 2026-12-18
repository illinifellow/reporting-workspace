/**
 * Removing key images by command ("Remove the last key image", "Remove all key images"): which image
 * counts as the last one added, that one or every image goes in a single step the editor's undo
 * brings back whole, and both commands are refused with a reason on a report that cannot change or
 * holds no key image. Breaks if the last image is taken by its place in the report instead of when
 * it was added, a removal leaves an image behind or takes text along, an undo restores only part of
 * it, or a command runs where it cannot apply.
 */
import { getSchema } from "@tiptap/core";
import { history, undo } from "@tiptap/pm/history";
import { EditorState } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import type { CommandContext } from "@/modules/command/types";
import { REPORT_COMMANDS } from "@/modules/report/commands";
import { Caption, KeyImage } from "@/modules/report/editor/keyImageNode";
import {
  lastKeyImageId,
  removeKeyImages,
} from "@/modules/report/editor/keyImageRules";
import { uuidv7 } from "@/modules/keyimage/uuid";

const schema = getSchema([
  StarterKit.configure({ dropcursor: false, link: false }),
  Caption,
  KeyImage,
]);

const fixedRandom = (bytes: Uint8Array) => bytes.fill(7);
const OLDER = uuidv7(1_700_000_000_000, fixedRandom);
const NEWER = uuidv7(1_700_000_005_000, fixedRandom);

const image = (id: string) => ({
  type: "keyImage",
  attrs: { id },
  content: [{ type: "caption", content: [{ type: "text", text: id }] }],
});

const paragraph = (text: string) => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});

const stateOf = (...content: object[]) =>
  EditorState.create({
    schema,
    doc: schema.nodeFromJSON({ type: "doc", content }),
    plugins: [history()],
  });

const blocks = (state: EditorState) =>
  state.doc.content.content.map((node) =>
    node.type.name === "keyImage" ? `img:${node.attrs.id}` : node.textContent,
  );

describe("removing key images", () => {
  it("takes the image added last, wherever it stands in the report", () => {
    const state = stateOf(
      paragraph("Findings"),
      image(NEWER),
      paragraph("Disc bulge"),
      image(OLDER),
    );
    expect(lastKeyImageId(state.doc)).toBe(NEWER);
    const tr = removeKeyImages(state, "last");
    expect(blocks(state.apply(tr!))).toEqual([
      "Findings",
      "Disc bulge",
      `img:${OLDER}`,
    ]);
  });

  it("takes the lowest image when the ids carry no time", () => {
    const state = stateOf(image("a"), paragraph("text"), image("b"));
    expect(lastKeyImageId(state.doc)).toBe("b");
  });

  it("removes every image and keeps the text, in one undo step", () => {
    const state = stateOf(
      image(OLDER),
      paragraph("Findings"),
      image(NEWER),
      paragraph("Impression"),
    );
    const removed = state.apply(removeKeyImages(state, "all")!);
    expect(blocks(removed)).toEqual(["Findings", "Impression"]);
    let restored = removed;
    undo(removed, (tr) => {
      restored = removed.apply(tr);
    });
    expect(blocks(restored)).toEqual(blocks(state));
  });

  it("leaves a report made only of images valid", () => {
    const state = stateOf(image(OLDER), image(NEWER));
    const removed = state.apply(removeKeyImages(state, "all")!);
    expect(blocks(removed).some((block) => block.startsWith("img:"))).toBe(
      false,
    );
    expect(() => removed.doc.check()).not.toThrow();
  });

  it("does nothing on a report without key images", () => {
    const state = stateOf(paragraph("Findings"));
    expect(lastKeyImageId(state.doc)).toBeNull();
    expect(removeKeyImages(state, "last")).toBeNull();
    expect(removeKeyImages(state, "all")).toBeNull();
  });

  it.each(["report.keyImage.removeLast", "report.keyImage.removeAll"])(
    "refuses %s with a reason on a signed report or one without key images",
    (id) => {
      const command = REPORT_COMMANDS.find((entry) => entry.id === id)!;
      const context = { reportEditBlock: "reportSigned" } as CommandContext;
      expect(command.when?.(context, undefined)).toBe("reportSigned");
      expect(
        command.when?.({ reportEditBlock: null } as CommandContext, undefined),
      ).toBe("noKeyImages");
    },
  );
});
