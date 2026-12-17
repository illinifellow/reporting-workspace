/**
 * The status bar's message bus: which message the bar shows for the focused context, and how a
 * message's copy keys are resolved. Breaks if a pane's own message loses to another source while
 * it has the focus, or if a command's refusal stops naming the command and the reason.
 */
import { resolveCommandStrings } from "@/modules/command/strings";
import { DEFAULT_LOCALE } from "@/modules/i18n";
import type { StatusMessage } from "@/modules/status/reducer";
import { pickContextMessage } from "@/modules/status/selectors";
import { messageText, resolveStatusStrings } from "@/modules/status/strings";

const message = (
  source: string,
  key: string,
  at: number,
  params = {},
): StatusMessage => ({
  source,
  key,
  params,
  tone: "default",
  at,
});

describe("status bus", () => {
  const messages = [
    message("worklist", "worklistUpdated", 1, { time: "14:31" }),
    message("settings", "settingSaved", 2),
    message("workstation", "layoutReset", 3),
  ];

  it("shows the focused context's newest message", () => {
    expect(pickContextMessage(messages, "worklist")?.key).toBe(
      "worklistUpdated",
    );
    expect(pickContextMessage(messages, "settings")?.key).toBe("settingSaved");
  });

  it("falls back to the newest message of any source", () => {
    expect(pickContextMessage(messages, "viewer")?.key).toBe("layoutReset");
    expect(pickContextMessage([], "viewer")).toBeNull();
  });

  it("resolves command and reason keys in a refusal", () => {
    const text = messageText(
      message("command", "commandUnavailable", 4, {
        commandId: "dock.focus.viewer",
        reasonKey: "noCase",
      }),
      resolveStatusStrings(DEFAULT_LOCALE),
      resolveCommandStrings(DEFAULT_LOCALE),
    );
    expect(text).toBe(
      "Show or hide the viewer: Open a case from the worklist first.",
    );
  });
});
