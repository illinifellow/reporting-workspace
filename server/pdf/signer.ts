/**
 * The signer line of the report PDF: the name as signed, followed by the professional title when
 * the profile carries one ("John Doe, MD"), both read from the `users` row.
 */

/**
 * Builds the signer's name as printed under the signature.
 *
 * @param displayName - The profile's name as signed on reports.
 * @param title - The profile's professional title; `null` or blank prints the name alone.
 * @returns `"<name>, <title>"`, or the name alone without a title.
 */
export const formatSignerName = (displayName: string, title: string | null) =>
  title?.trim() ? `${displayName}, ${title.trim()}` : displayName;
