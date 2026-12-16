/**
 * The clipboard write. Breaks if a copy that did not happen resolves as if it did.
 */
import { writeTextToClipboard } from "@/modules/clipboard";

const writeText = jest.fn<Promise<void>, [string]>();

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
  jest.spyOn(document, "hasFocus").mockReturnValue(true);
});

describe("writeTextToClipboard", () => {
  it("writes the text", async () => {
    await writeTextToClipboard("L4-L5 disc bulge.");
    expect(writeText).toHaveBeenCalledWith("L4-L5 disc bulge.");
  });

  it("refuses empty text and an unfocused page without touching the clipboard", async () => {
    await expect(writeTextToClipboard("")).rejects.toThrow(/no text/);
    jest.spyOn(document, "hasFocus").mockReturnValue(false);
    await expect(writeTextToClipboard("text")).rejects.toThrow(/focus/);
    expect(writeText).not.toHaveBeenCalled();
  });

  it("passes on the browser's refusal", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    await expect(writeTextToClipboard("text")).rejects.toThrow("denied");
  });
});
