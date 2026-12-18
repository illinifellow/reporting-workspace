/**
 * The floating transcript: the composer over the whole workspace while voice listens and the Voice
 * pane is not shown (closed, folded to a strip, or in its own window).
 *
 * It stands bottom-centre just above the status bar until it is dragged — by any spot of its body
 * except the microphone, with no grip — and is dropped where the reader leaves it; the spot is kept
 * on this computer and in the synced state (`voice/FLOATING_DROPPED`), and is pulled back inside
 * the window when the window shrinks. It breathes softly, and its glow follows the voice. Under the
 * phrase it shows the chain of the steps the phrase became, live, as the Voice pane's log does,
 * and a question waiting for an answer (a confirmation before a command that cannot be taken
 * back) with its choices, answered by voice or a click.
 */
import { Presence } from "@/components/presence";
import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { useStrings } from "@/modules/i18n";
import { Composer } from "@/modules/voice/components/composer";
import { HelpButton } from "@/modules/voice/components/helpbutton";
import styles from "@/modules/voice/components/floating/index.module.scss";
import { VOICE_CONFIG } from "@/modules/voice/config";
import { voiceActions } from "@/modules/voice/reducer";
import {
  selectFloatingSpot,
  selectPlateHome,
  selectVoicePartial,
  selectVoiceQuestion,
} from "@/modules/voice/selectors";
import { resolveVoiceStrings } from "@/modules/voice/strings";
import { VoiceChain } from "@/modules/voice/components/chain";
import {
  useComposerProps,
  useCurrentChain,
  useVoiceSettled,
  useLogHandlers,
} from "@/modules/voice/useVoiceView";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/**
 * Keeps a spot inside the window: at least `keepVisible` px of the block stay in view.
 *
 * @param spot - Top-left corner, px.
 * @param size - The block's size, px.
 * @param view - The window's size, px.
 * @returns The spot, moved inside when needed.
 */
export const clampSpot = (
  spot: { x: number; y: number },
  size: { width: number; height: number },
  view: { width: number; height: number },
): { x: number; y: number } => {
  const keep = VOICE_CONFIG.floating.keepVisible;
  return {
    x: Math.min(Math.max(spot.x, keep - size.width), view.width - keep),
    y: Math.min(Math.max(spot.y, 0), view.height - keep),
  };
};

/** @returns The floating transcript, or nothing. */
export const VoiceFloating = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveVoiceStrings);
  const home = useAppSelector(selectPlateHome);
  const partial = useAppSelector(selectVoicePartial);
  const spot = useAppSelector(selectFloatingSpot);
  const question = useAppSelector(selectVoiceQuestion);
  const composer = useComposerProps();
  const chain = useCurrentChain();
  const settled = useVoiceSettled();
  const { onAction } = useLogHandlers();
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const [dragSpot, setDragSpot] = useState<{ x: number; y: number } | null>(
    null,
  );
  if (home !== "floating") return null;
  const view =
    typeof window === "undefined"
      ? { width: Infinity, height: Infinity }
      : { width: window.innerWidth, height: window.innerHeight };
  const box = root.current?.getBoundingClientRect();
  const placed = dragSpot ?? spot;
  const at = placed
    ? clampSpot(
        placed,
        { width: box?.width ?? 0, height: box?.height ?? 0 },
        view,
      )
    : null;
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button > 0 || (event.target as Element).closest("button")) return;
    const rect = event.currentTarget.getBoundingClientRect();
    drag.current = {
      dx: event.clientX - rect.left,
      dy: event.clientY - rect.top,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragSpot({ x: rect.left, y: rect.top });
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    setDragSpot({
      x: event.clientX - drag.current.dx,
      y: event.clientY - drag.current.dy,
    });
  };
  const onPointerUp = () => {
    if (!drag.current) return;
    drag.current = null;
    if (at) dispatch(voiceActions.FLOATING_DROPPED(at));
    setDragSpot(null);
  };
  return (
    <div
      ref={root}
      className={styles.floating}
      data-placed={at ? true : undefined}
      data-dragging={dragSpot ? true : undefined}
      style={
        at
          ? ({
              "--floatingX": `${at.x}px`,
              "--floatingY": `${at.y}px`,
            } as CSSProperties)
          : ({
              "--floatingBottomGap": `${VOICE_CONFIG.floating.bottomGap}px`,
            } as CSSProperties)
      }
      role={"region"}
      aria-label={strings.composer.floating}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <Composer
        {...composer}
        hintAction={<HelpButton />}
        {...(composer.prompt && chain && !settled
          ? { text: chain.text, prompt: false }
          : {})}
        className={styles.composer}
      >
        {/* Always drawn, empty while there is no chain, so the chain fades out when it goes. */}
        <VoiceChain
          steps={chain && !partial && !settled ? chain.props.steps : []}
          busy={null}
          missed={null}
          label={chain?.props.label ?? ""}
          onAction={onAction}
        />
        <Presence<HTMLDivElement, typeof question> value={question}>
          {({ ref, exitProps }, shownQuestion) => (
            <div
              ref={ref}
              {...exitProps}
              className={styles.question}
              role={"group"}
            >
              <p className={styles.questionText}>
                <span className={styles.questionTitle}>
                  {shownQuestion.confirm
                    ? strings.confirm.title
                    : strings.questionTitle}
                </span>
                {shownQuestion.text || strings.question}
              </p>
              <div className={styles.choices}>
                {shownQuestion.choices.map((choice, index) => (
                  <button
                    key={choice.label}
                    type={"button"}
                    className={`${styles.choice} mono`}
                    data-confirm={
                      shownQuestion.confirm && index === 0 ? true : undefined
                    }
                    onClick={() =>
                      dispatch(voiceActions.ANSWERED({ choice: index }))
                    }
                  >
                    {choice.label}
                  </button>
                ))}
              </div>
              <p className={styles.questionHint}>
                {shownQuestion.confirm
                  ? strings.confirm.hint
                  : strings.questionHint}
              </p>
            </div>
          )}
        </Presence>
      </Composer>
    </div>
  );
};

export default VoiceFloating;
