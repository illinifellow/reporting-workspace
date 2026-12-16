"use client";
/**
 * @file Likeness: a face generated in the page from a seed (`@dicebear/core`, `notionists`).
 * Kept apart from the userpic so the library loads only where a likeness is shown; nothing leaves
 * the machine, and one seed always gives the same face.
 */
import { createAvatar } from "@dicebear/core";
import { notionists } from "@dicebear/collection";
import { useMemo } from "react";

/** Backgrounds a likeness may get: the product's accents. */
const BACKGROUNDS = [
  "1365fc",
  "7a5af8",
  "2f9e6f",
  "d8973c",
  "c2553f",
  "3aa5c4",
];

/**
 * The one recipe of a likeness, shared by the page and the PDF.
 *
 * @param seed - Input the face is generated from.
 * @returns The generated image: `toString()` gives SVG text, `toDataUri()` a data URI.
 */
export const createLikeness = (seed: string) =>
  createAvatar(notionists, {
    seed,
    backgroundColor: BACKGROUNDS,
    radius: 50,
    scale: 130,
  });

/** Props of {@link Likeness}. */
export interface LikenessProps {
  /** Input the face is generated from. */
  seed: string;
  /** Class placing the image. */
  className?: string;
}

/**
 * @param props - {@link LikenessProps}.
 * @returns A decorative `<img>` (empty `alt`) with the face as a data URI, rebuilt per seed.
 */
export const Likeness = ({ seed, className }: LikenessProps) => {
  const source = useMemo(() => createLikeness(seed).toDataUri(), [seed]);
  // A data URI leaves nothing for next/image to optimise.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={source} alt={""} className={className} />;
};

export default Likeness;
