"use client";
/**
 * @file The generated half of the mark: one person's portrait, drawn in the page.
 *
 * Split out of {@link module:index} so the LIBRARY that draws it is split out with
 * it. `@dicebear/core` and the `notionists` style are around ninety kilobytes, the
 * mark sits in the top bar of every screen, and the portrait is off unless the
 * viewer asked for it — so the parent loads this lazily and the initials path costs
 * nothing. Nothing else changes: the portrait is still rendered locally, so no
 * request leaves the machine and no identity is handed to a third party.
 *
 * The portrait is DETERMINISTIC: one seed always yields the same face, on every
 * machine, in every session and in both themes.
 *
 * Key dependencies: `@dicebear/core` with the `notionists` style from
 * `@dicebear/collection`.
 */
import { createAvatar } from "@dicebear/core";
import { notionists } from "@dicebear/collection";
import { useMemo } from "react";

/**
 * The grounds a portrait is set on — the product's own accents rather than the
 * library's defaults, so a mark never reads as pasted in from another application.
 */
const GROUNDS = ["1365fc", "7a5af8", "2f9e6f", "d8973c", "c2553f", "3aa5c4"];

/**
 * Builds the portrait of one seed: the single recipe every surface draws (the app, the PDF).
 *
 * @param seed - The string the portrait is generated from.
 * @returns The generated avatar (SVG text via `toString()`, a data URI via `toDataUri()`).
 */
export const buildPortrait = (seed: string) =>
  createAvatar(notionists, {
    seed,
    backgroundColor: GROUNDS,
    radius: 50,
    scale: 130,
  });

/** Props for {@link Portrait}. */
export interface PortraitProps {
  /** The string the portrait is generated from. */
  seed: string;
  /** Class the mark places this image with. */
  className?: string;
}

/**
 * Draws the portrait for one seed.
 *
 * @param props - {@link PortraitProps}.
 * @returns The generated image, as an inline data URI.
 */
export const Portrait = ({ seed, className }: PortraitProps) => {
  /**
   * The portrait as a data URI, rebuilt only when the seed changes — rendering SVG
   * is cheap but not free, and this sits in the top bar of every screen.
   */
  const portrait = useMemo(() => buildPortrait(seed).toDataUri(), [seed]);
  // Decorative: the person's name stands beside it, so the mark announces nothing
  // of its own. Not `next/image`: the source is an inline data URI the optimizer
  // cannot improve on.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={portrait} alt={""} className={className} />;
};

export default Portrait;
