/**
 * Mono font loader: registers every configured face once and survives a face that fails. Breaks if
 * the font is fetched on every call or one bad file blocks the others.
 */
import { ensureMonoFontLoaded, MONO_FONT_CONFIG } from "@/modules/monoFont";

describe("mono font loader", () => {
  it("adds each face once and skips a failing one", async () => {
    const added: unknown[] = [];
    let created = 0;
    Object.defineProperty(document, "fonts", {
      value: { add: (face: unknown) => added.push(face) },
      configurable: true,
    });
    (globalThis as { FontFace?: unknown }).FontFace = class {
      constructor() {
        created += 1;
      }
      load() {
        return created === 1
          ? Promise.reject(new Error("blocked"))
          : Promise.resolve(this);
      }
    };
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    await ensureMonoFontLoaded();
    await ensureMonoFontLoaded();
    expect(created).toBe(MONO_FONT_CONFIG.faces.length);
    expect(added).toHaveLength(MONO_FONT_CONFIG.faces.length - 1);
  });
});
