/**
 * UUIDv7 (RFC 9562): a 48-bit millisecond timestamp, then random bits, so ids made by the client
 * sort by creation time and never collide in practice.
 */

/**
 * Makes a UUIDv7.
 *
 * @param now - Milliseconds since the epoch (tests pass a fixed value).
 * @param random - Fills a byte array with random values (tests pass their own).
 * @returns The id in canonical form, lowercase.
 */
export const uuidv7 = (
  now: number = Date.now(),
  random: (bytes: Uint8Array) => Uint8Array = (bytes) =>
    crypto.getRandomValues(bytes),
): string => {
  const bytes = random(new Uint8Array(16));
  let time = now;
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = time % 256;
    time = Math.floor(time / 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
};
