/**
 * Report text highlights: raising, removing and clearing them through the editor's commands.
 * Catches a plugin state that throws while a highlight is removed or cleared (the editor, and the
 * case route with it, crashed on opening a case), a removed highlight still reported as live, and
 * one that never leaves.
 */
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Highlights, highlightsOf } from "@/modules/report/editor/highlights";

/** @returns An editor holding one paragraph, with the highlights extension. */
const editorWithText = () =>
  new Editor({
    extensions: [
      StarterKit.configure({ dropcursor: false, link: false }),
      Highlights,
    ],
    content: "<p>Mild disc bulge at L4-L5 on the left.</p>",
  });

/** @returns Once queued promise callbacks (the purge after an exit motion) have run. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("report highlights", () => {
  it("clears and removes without throwing when there is nothing to remove", () => {
    const editor = editorWithText();
    expect(() => editor.commands.clearHighlights()).not.toThrow();
    expect(() => editor.commands.removeHighlights(["absent"])).not.toThrow();
    expect(highlightsOf(editor.state)).toEqual([]);
    editor.destroy();
  });

  it("removes and clears raised highlights, which then leave and are purged", async () => {
    const editor = editorWithText();
    editor.commands.addHighlights([
      { id: "a", kind: "recheck", from: 1, to: 5 },
      { id: "b", kind: "recheck", from: 6, to: 10 },
      { id: "c", kind: "added", from: 11, to: 15 },
    ]);
    expect(
      highlightsOf(editor.state)
        .map(({ id }) => id)
        .sort(),
    ).toEqual(["a", "b", "c"]);
    expect(() => editor.commands.removeHighlights(["a"])).not.toThrow();
    expect(
      highlightsOf(editor.state)
        .map(({ id }) => id)
        .sort(),
    ).toEqual(["b", "c"]);
    expect(() => editor.commands.clearHighlights()).not.toThrow();
    expect(highlightsOf(editor.state)).toEqual([]);
    await flush();
    expect(editor.view.dom.querySelector("[data-highlight-id]")).toBeNull();
    editor.destroy();
  });

  it("survives a highlight whose text was deleted before it is removed", () => {
    const editor = editorWithText();
    editor.commands.addHighlights([
      { id: "a", kind: "recheck", from: 1, to: 5 },
    ]);
    editor.commands.deleteRange({ from: 1, to: 6 });
    expect(() => editor.commands.removeHighlights(["a"])).not.toThrow();
    expect(() => editor.commands.clearHighlights()).not.toThrow();
    editor.destroy();
  });
});
