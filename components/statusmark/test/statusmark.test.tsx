/**
 * @jest-environment node
 */
/**
 * Status mark: the state travels to the stylesheet as `data-state` on one always-mounted element,
 * hidden from assistive technology. Breaks if the mark unmounts between states (it would pop instead
 * of shrinking out) or starts announcing itself over the consumer's words.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { StatusMark } from "@/components/statusmark";

describe("status mark", () => {
  it("keeps the dot and the ring mounted in every state, the state on the root", () => {
    for (const state of ["none", "ok", "busy"] as const) {
      const markup = renderToStaticMarkup(<StatusMark state={state} />);
      expect(markup).toContain(`data-state="${state}"`);
      expect(markup).toContain('aria-hidden="true"');
      expect(markup.match(/<span/g)).toHaveLength(4);
    }
  });
});
