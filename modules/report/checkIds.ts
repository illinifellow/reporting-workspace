/**
 * Ids that tie a "please re-check" highlight in the text to its card in the Checks panel: the
 * source's prefix plus the remark's own id. The laterality and assist sagas put them on the
 * highlights; the Checks panel and the hover explanation read them back.
 */

/** Prefix of each source's highlight and card ids. */
export const CHECK_ID_PREFIX = {
  laterality: "laterality:",
  assist: "assist:",
} as const;
