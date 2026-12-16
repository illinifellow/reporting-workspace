/**
 * Which prior a comparison hangs beside the target: the newest prior of the same body region,
 * read from the studies' descriptions (`MR LUMBAR SPINE`, `C-SPINE`, `MRI L SPINE`). A prior of
 * another region is never compared; a study whose description names no region matches nothing.
 */
import type { ViewerStudy } from "@/modules/ohifext/reducer";

/** Words naming a region, by the region they name. */
const REGION_OF_WORD: Readonly<Record<string, string>> = {
  cspine: "cervical",
  cervical: "cervical",
  cerv: "cervical",
  neck: "cervical",
  tspine: "thoracic",
  thoracic: "thoracic",
  thor: "thoracic",
  dorsal: "thoracic",
  lspine: "lumbar",
  lumbar: "lumbar",
  lumb: "lumbar",
  lumbosacral: "lumbar",
  lsspine: "lumbar",
  sspine: "lumbar",
  sacrum: "lumbar",
  sacral: "lumbar",
  head: "head",
  brain: "head",
  skull: "head",
  shoulder: "shoulder",
  elbow: "elbow",
  wrist: "wrist",
  hand: "hand",
  hip: "hip",
  knee: "knee",
  ankle: "ankle",
  foot: "foot",
  pelvis: "pelvis",
  abdomen: "abdomen",
  chest: "chest",
};

/** Spine letters before the word `spine` (`C T L spine`). */
const SPINE_LETTER: Readonly<Record<string, string>> = {
  c: "cervical",
  t: "thoracic",
  l: "lumbar",
  s: "lumbar",
};

/**
 * The body regions a description names.
 *
 * @param description - A study description; any text.
 * @returns The regions, without repeats; empty when none is named.
 */
export const regionsOf = (description: string): Set<string> => {
  const words = description
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const regions = new Set<string>();
  words.forEach((word, index) => {
    if (REGION_OF_WORD[word]) regions.add(REGION_OF_WORD[word]);
    if (word !== "spine") return;
    for (let back = index - 1; back >= 0 && SPINE_LETTER[words[back]]; back--)
      regions.add(SPINE_LETTER[words[back]]);
  });
  return regions;
};

/**
 * The prior to compare with.
 *
 * @param studies - The studies of one viewer, target first, priors newest first.
 * @returns The first prior sharing a region with the target; `null` when there is no target, no
 *   prior, or no prior of the same region.
 */
export const comparisonPriorOf = (
  studies: readonly ViewerStudy[],
): ViewerStudy | null => {
  const target = studies.find((study) => study.role === "target");
  if (!target) return null;
  const targetRegions = regionsOf(target.description);
  return (
    studies.find(
      (study) =>
        study.role === "prior" &&
        [...regionsOf(study.description)].some((region) =>
          targetRegions.has(region),
        ),
    ) ?? null
  );
};
