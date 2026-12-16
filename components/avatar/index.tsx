"use client";
/**
 * @file avatar — the small round mark that stands for one person.
 *
 * Two forms, one box: the person's INITIALS on the brand disc, or a PORTRAIT generated
 * from their identity. Which form is shown is the consumer's to say; the component holds
 * no preference of its own and knows nothing about who is signed in.
 *
 * A LIBRARY, NOT A SERVICE. The portrait comes from `@dicebear/core`, which renders the
 * SVG in the page — no request leaves the machine and no identity is handed to a third
 * party. That matters here beyond taste: the seed is a clinician's account. It lives in
 * {@link module:portrait}; the consumer hands in the component that draws it
 * (`portrait`), so how and when that library is fetched is the consumer's to decide.
 *
 * The portrait is DETERMINISTIC: one seed always yields the same face, so a person's
 * mark is the same on every machine, in every session and in both themes.
 *
 * EACH FORM CHANGES ON ITS OWN INPUT: the seed gives the portrait another face, the
 * ground gives the initials another disc to sit on, and neither touches the other. What
 * those inputs MEAN — an account, a role, how often somebody asked for a new mark — is
 * the consumer's business; nothing of it is known here.
 *
 * Key dependencies: `classnames` and the component CSS module.
 */
import classnames from "classnames";
import type { ComponentType } from "react";
import type { PortraitProps } from "@/components/avatar/portrait";
import styles from "@/components/avatar/index.module.scss";

/**
 * The grounds the INITIALS disc can be set on, past the brand gradient it ships with.
 *
 * Six, drawn from the same hues the portrait's backgrounds use, so a new disc is as
 * plainly a new mark as a new face is. They are classes rather than colour strings
 * because a background belongs in the stylesheet; the component only picks which one.
 */
const GRADIENTS = [
  styles._ground1,
  styles._ground2,
  styles._ground3,
  styles._ground4,
  styles._ground5,
  styles._ground6,
];

/**
 * Props for {@link Avatar}.
 */
export interface AvatarProps {
  /** The letters shown when no portrait is drawn — usually one or two. */
  initials: string;
  /** The string the portrait is generated from. */
  seed: string;
  /**
   * Which ground the INITIALS disc is set on. `0` (the default) is the product's
   * brand gradient; every other number picks one of the mark's own grounds, cycling,
   * so a consumer counting something upward gets a visibly different disc each time.
   * Ignored while a portrait is drawn, which carries its own background.
   */
  ground?: number;
  /** Draw the portrait instead of showing the initials. */
  drawn?: boolean;
  /**
   * The component that draws the portrait from `seed`, rendered only while `drawn` is set
   * (usually {@link module:portrait}, or a lazily loaded wrapper of it).
   */
  portrait: ComponentType<PortraitProps>;
  className?: string;
}

/**
 * Renders one person's mark.
 *
 * @param props - {@link AvatarProps}.
 * @returns The disc, carrying either the initials or the generated portrait.
 */
export const Avatar = ({
  initials,
  seed,
  ground = 0,
  drawn = false,
  portrait: Portrait,
  className,
}: AvatarProps) => {
  return (
    <span
      className={classnames(
        styles.avatar,
        // No ground at `0`, which leaves the brand gradient the stylesheet declares.
        ground ? GRADIENTS[(ground - 1) % GRADIENTS.length] : null,
        className,
      )}
      aria-hidden={true}
    >
      {drawn ? <Portrait seed={seed} className={styles.drawn} /> : initials}
    </span>
  );
};

export default Avatar;
