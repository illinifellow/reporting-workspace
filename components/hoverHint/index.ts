/**
 * @file components/hoverHint — public barrel for the contextual hover-hint
 * system. Re-exports the provider, the target-side {@link useHoverHint} hook, the
 * status-bar {@link useActiveHoverHint} reader + {@link HoverHintDisplay} readout,
 * the {@link useOverflowMeasure} hook, and the marquee-plan primitives, so
 * consumers import from one entry point.
 *
 * How an element opts in: spread the hook onto it —
 * `<Button {...useHoverHint(s["undoHint"])} aria-label={...} />`. The hint copy
 * lives in the consuming module's own `strings.yaml`, never a central dictionary. An element
 * drawn in a loop or without a component of its own carries `data-hint={text}` instead (plus
 * `data-hint-clipped` for a hint shown only while its text is cut); never a native `title`.
 */
export {
  HoverHintProvider,
  useHoverHint,
  useActiveHoverHint,
  HOVER_HINT_DWELL_MS,
  HINT_ATTRIBUTE,
  HINT_CLIPPED_ATTRIBUTE,
} from "@/components/hoverHint/context";
export type {
  HoverHintProviderProps,
  HoverHintHandlers,
} from "@/components/hoverHint/context";
export {
  HoverHintDisplay,
  default as HoverHintDisplayDefault,
} from "@/components/hoverHint/hoverHintDisplay";
export type { HoverHintDisplayProps } from "@/components/hoverHint/hoverHintDisplay";
export { useOverflowMeasure } from "@/components/hoverHint/useOverflowMeasure";
export {
  buildMarqueePlan,
  MARQUEE_SPEED_PX_PER_SEC,
  MARQUEE_START_DWELL_MS,
  MARQUEE_END_DWELL_MS,
} from "@/components/hoverHint/marqueePlan";
export type {
  MarqueePlan,
  StaticMarqueePlan,
  AnimatedMarqueePlan,
  MarqueePhase,
  MarqueeDwellPhase,
  MarqueeScrollPhase,
  MarqueePlanInput,
} from "@/components/hoverHint/marqueePlan";
