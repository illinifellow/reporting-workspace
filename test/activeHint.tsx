/**
 * @file The hover-hint readout probe every suite that asserts a status-bar hint mounts.
 *
 * Part of the Jest support layer (`test/`), alongside `test/consoleCapture.ts` and
 * `test/rawStorage.ts`. A hint is not rendered by the control that raises it: the
 * control publishes it and whatever plays the status bar reads it back through
 * {@link useActiveHoverHint}. A test therefore has to mount a reader of its own inside
 * the provider, and nine suites had each written their own — three shapes, two test
 * ids, two empty-state spellings. This is the one shape.
 */

import { useActiveHoverHint } from "@/components/hoverHint";

/** Test id the probe stamps, and the handle a suite queries it by. */
export const ACTIVE_HINT_TESTID = "active-hint";

/** Text the probe shows while no hint is raised. */
export const NO_ACTIVE_HINT = "NONE";

/**
 * Renders the hint currently raised for the status bar, or {@link NO_ACTIVE_HINT}.
 *
 * Mount it inside the `HoverHintProvider` under test and read it with
 * `screen.getByTestId(ACTIVE_HINT_TESTID)`. It holds no state of its own, so what it
 * shows is exactly what the provider publishes at that render.
 *
 * @returns The readout element.
 */
export const ActiveHint = () => (
  <span data-testid={ACTIVE_HINT_TESTID}>
    {useActiveHoverHint() ?? NO_ACTIVE_HINT}
  </span>
);
