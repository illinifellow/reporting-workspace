/**
 * QR code of a text as one SVG path, for vector drawing in the report PDF (the signature block
 * prints the verification address as a QR code).
 */
import QRCode from "qrcode";

/** A QR code drawn as one path in a square of `size` modules (quiet zone not included). */
export type QrPath = { size: number; d: string };

/**
 * Encodes `text` as a QR code (error correction M) and outlines its dark modules.
 *
 * @param text - Text to encode, e.g. the signature verification address; must be non-empty.
 * @returns The module count per side and a path of one rectangle per horizontal run of dark
 *   modules, in module units with the origin at the top-left module.
 * @throws When `text` is empty or too long for a QR code.
 */
export const qrPath = (text: string): QrPath => {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  const { size, data } = modules;
  const runs: string[] = [];
  for (let row = 0; row < size; row += 1) {
    let column = 0;
    while (column < size) {
      if (!data[row * size + column]) {
        column += 1;
        continue;
      }
      const start = column;
      while (column < size && data[row * size + column]) column += 1;
      runs.push(`M${start} ${row}h${column - start}v1h${start - column}z`);
    }
  }
  return { size, d: runs.join("") };
};
