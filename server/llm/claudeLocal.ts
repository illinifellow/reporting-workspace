/**
 * Claude Code provider for the developer's own machine: runs `claude -p` through his subscription.
 *
 * Local only — a Claude subscription cannot serve a deployed server, and a deployment has no
 * `claude` binary, so selecting it there fails the call (502 LLM_FAILED). The structured answer is
 * asked for in the prompt and parsed from the reply text.
 */
import { execFile } from "node:child_process";
import { SERVER_CONFIG } from "@/server/config";
import type { LlmProvider } from "@/server/llm";

/** The Claude Code provider. */
export const claudeLocalProvider: LlmProvider = {
  name: "claude-local",
  complete: (request, signal) =>
    new Promise((resolve, reject) => {
      const { command } = SERVER_CONFIG.llm.claudeLocal;
      const model =
        request.tuning?.claudeModel ?? SERVER_CONFIG.llm.claudeLocal.model;
      const prompt = `${request.system}\n\nAnswer with one JSON object only, matching this JSON schema:\n${JSON.stringify(request.schema)}\n\n${request.user}`;
      execFile(
        command,
        ["-p", prompt, "--model", model, "--output-format", "text"],
        { signal, maxBuffer: 1_048_576 },
        (error, stdout) => {
          if (error) {
            reject(error);
            return;
          }
          const json = stdout.slice(
            stdout.indexOf("{"),
            stdout.lastIndexOf("}") + 1,
          );
          try {
            resolve({ answer: JSON.parse(json), model });
          } catch (parseError) {
            reject(parseError);
          }
        },
      );
    }),
};
