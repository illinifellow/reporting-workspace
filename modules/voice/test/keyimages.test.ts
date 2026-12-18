/**
 * Voice phrases for removing key images, and the phrases offered when nothing was made of what was
 * said. Breaks if "remove key images" stops reaching a removal, removing every image runs without a
 * yes, "undo that" cannot take a removal back, or the offered phrases follow the verb said instead
 * of the thing named (offering "remove the filter" for key images).
 */
import { VOICE_CONFIG } from "@/modules/voice/config";
import {
  matchClause,
  suggestPhrases,
  type MatchSources,
} from "@/modules/voice/matcher";

const everything: MatchSources = {
  schemaOf: () => null,
  names: {},
  cases: [],
};

describe("key image removal by voice", () => {
  it.each([
    ["remove the last key image", "report.keyImage.removeLast"],
    ["delete the latest image", "report.keyImage.removeLast"],
    ["remove key images", "report.keyImage.removeAll"],
    ["remove all key images", "report.keyImage.removeAll"],
    ["delete all the images", "report.keyImage.removeAll"],
  ])("reads %s as %s", (said, commandId) => {
    expect(matchClause(said, everything)?.commandId).toBe(commandId);
  });

  it("asks before removing every image, and both removals can be undone", () => {
    expect(VOICE_CONFIG.confirm.commands).toContain(
      "report.keyImage.removeAll",
    );
    expect(VOICE_CONFIG.confirm.commands).not.toContain(
      "report.keyImage.removeLast",
    );
    expect(VOICE_CONFIG.undo.inverse["report.keyImage.removeLast"]).toEqual({
      command: "report.undo",
      args: "none",
    });
    expect(VOICE_CONFIG.undo.inverse["report.keyImage.removeAll"]).toEqual({
      command: "report.undo",
      args: "none",
    });
  });

  it("offers the commands naming the same things before those sharing the verb", () => {
    expect(suggestPhrases("remove key images", everything, 3)).toEqual([
      "remove the last key image",
      "remove all key images",
      "add a key image",
    ]);
  });

  it("ranks by closeness alone when only a verb was said", () => {
    const offered = suggestPhrases("remove", everything, 3);
    expect(offered).toHaveLength(3);
    expect(offered.every((phrase) => /\bremove\b/.test(phrase))).toBe(true);
  });
});
