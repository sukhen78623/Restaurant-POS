// Turns a black-and-white picture of a ticket into ESC/POS bytes, which almost every thermal receipt printer understands.
// We print the ticket as a picture ("graphic mode"). That is why it works with any brand, any language
// (English, Bengali, Hindi...) and later with a logo, without needing printer-specific text settings.

export const WIDTH_DOTS = { 58: 384, 80: 576 };

// bitmap = { width, height, pixels } where pixels[y * width + x] is 1 for black and 0 for white.
export function packBitmap(bitmap) {
  const { width, height, pixels } = bitmap;
  const bytesPerRow = Math.ceil(width / 8);
  const data = new Uint8Array(bytesPerRow * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixels[y * width + x]) data[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return { bytesPerRow, data };
}

const BAND = 128; // rows per raster command: very tall single images make some cheap printers fail

export function buildPrintJob(bitmap, { feedLines = 4, cut = false } = {}) {
  const { bytesPerRow, data } = packBitmap(bitmap);
  const parts = [Uint8Array.of(0x1b, 0x40)]; // ESC @  reset the printer
  for (let y = 0; y < bitmap.height; y += BAND) {
    const rows = Math.min(BAND, bitmap.height - y);
    // GS v 0 m xL xH yL yH  then the bytes: print a raster image
    parts.push(Uint8Array.of(0x1d, 0x76, 0x30, 0x00, bytesPerRow & 255, bytesPerRow >> 8, rows & 255, rows >> 8));
    parts.push(data.subarray(y * bytesPerRow, (y + rows) * bytesPerRow));
  }
  parts.push(Uint8Array.of(0x1b, 0x64, Math.max(0, Math.min(feedLines, 255)))); // ESC d n  feed paper
  if (cut) parts.push(Uint8Array.of(0x1d, 0x56, 0x42, 0x00)); // GS V 66 0  feed and cut (printers without a cutter ignore it)
  const total = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
