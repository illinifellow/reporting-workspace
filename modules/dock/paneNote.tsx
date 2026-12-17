"use client";
/**
 * @file dock/paneNote — the note that points a reader at a pane's own header controls.
 *
 * Part of the dock's chrome. A pane whose content could not be loaded says so in its body,
 * but the thing that would fix it — the reload control — lives in the HEADER, in a row that
 * is invisible until the header is hovered. The reader is therefore told a pane failed and
 * shown nothing to do about it. This draws the line between the two: a short note and an
 * arrow reaching up to the control, while the dock holds that row visible.
 *
 * IT IS THE DOCK'S AND NOT THE PANE CONTENT'S, because what it points at is the dock's own
 * chrome: content cannot draw an arrow to a control it does not render, cannot know where
 * that control sits at this pane's width, and cannot un-hide a row whose hover rule lives
 * in the dock's stylesheet. The host supplies only the words.
 *
 * IMPERSONAL: it names no failure, no module and no reason. A host raises it by putting a
 * string on its panel descriptor; what that string says is the host's business.
 *
 * TWO ELEMENTS. The words, and beside them a box anchored at one end to the words and at
 * the other to the control. Inside that box a single SVG path stretches with it
 * (`preserveAspectRatio="none"`), so the curve leans and bends as the pane narrows without
 * anything measuring or re-drawing it; the point is a CSS corner drawn outside the picture,
 * since a head stretched with the box would come out lopsided at every width but one.
 *
 * BOTH FADE IN AND OUT. The words fade in as the arrow draws itself; on leaving the two stay
 * mounted, faded on the shared exit motion, until the words' fade has played (`usePresence`).
 *
 * Key dependencies: the dock's CSS module, the presence helper.
 */
import { useRef } from "react";
import { usePresence } from "@/components/presence";
import styles from "@/modules/dock/chrome.module.scss";

/**
 * Draws the note and the arrow reaching from it to the pane's reload control.
 *
 * The two are siblings rather than one nested block because they are anchored to different
 * things: the words hang off the control, and the arrow spans from the words to it. Both
 * are decoration over the pane — the failure notice in the body carries the meaning — so
 * neither answers the pointer and the arrow is hidden from assistive technology.
 *
 * @param props.note - The words, already localized, from the host; absent while the note is not
 *   raised (the last words stay drawn while the note fades out).
 * @param props.open - Whether the note shows.
 * @returns The note and its arrow while shown or leaving, nothing otherwise.
 */
export const PaneNote = ({
  note,
  open,
}: {
  note: string | undefined;
  open: boolean;
}) => {
  const { mounted, ref, exitProps } = usePresence<HTMLParagraphElement>(open);
  const lastNote = useRef(note);
  if (note) lastNote.current = note;
  if (!mounted) return null;
  return (
    <>
      <p
        ref={ref}
        className={styles.paneNote}
        data-testid={"dock-pane-note"}
        {...exitProps}
      >
        {lastNote.current}
      </p>
      <span className={styles.paneNoteArrow} aria-hidden={true} {...exitProps}>
        {/* THE CURVE IS DRAWN, AND IT STRETCHES. The box around it is anchored to the words
          at one end and the control at the other, so it is a different shape at every pane
          width — and the path stretches with it (`preserveAspectRatio="none"`), which is
          what makes the line itself lean and bend rather than being a fixed picture scaled
          up. The stroke does NOT stretch with it (`vector-effect`), so the line keeps one
          weight however far the box is pulled.

          It leaves the words at the bottom-left, bulges toward the pane's trailing edge and
          arrives at the top-right running straight up into the control — the way round the
          failure notice rather than across it. */}
        <svg
          className={styles.paneNoteCurve}
          viewBox={"0 0 100 100"}
          preserveAspectRatio={"none"}
          fill={"none"}
        >
          <path
            d={"M2 97C58 101 99 74 98 3"}
            // Declares the curve's length as 1 for dash arithmetic ONLY — it scales nothing
            // that is drawn, so the stroke, its weight and its extent are untouched.
            pathLength={1}
            stroke={"currentColor"}
            strokeWidth={"1.5"}
            strokeLinecap={"round"}
            vectorEffect={"non-scaling-stroke"}
          />
        </svg>
      </span>
    </>
  );
};

export default PaneNote;
