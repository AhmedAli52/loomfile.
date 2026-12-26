/** 24-bit would lose transparency, so write a 32-bit BMP with an alpha mask (V4 header). */
export function encodeBmp({ width, height, data }) {
  const off = 14 + 108, out = new Uint8Array(off + width * height * 4), v = new DataView(out.buffer);
  out.set([66, 77]);
  [[2, out.length], [10, off], [14, 108], [18, width], [22, -height], [30, 3], [34, width * height * 4],
    [54, 0x00ff0000], [58, 0x0000ff00], [62, 0x000000ff], [66, 0xff000000], [70, 0x73524742]].forEach(([at, n]) => v.setInt32(at, n, true));
  v.setUint16(26, 1, true); v.setUint16(28, 32, true);
  for (let i = 0; i < width * height * 4; i += 4) out.set([data[i + 2], data[i + 1], data[i], data[i + 3]], off + i);
  return out;
}

/** An .ico file that holds PNG images, one per size. */
export function encodeIco(images) {
  const head = 6 + images.length * 16;
  const out = new Uint8Array(head + images.reduce((n, i) => n + i.png.length, 0)), v = new DataView(out.buffer);
  v.setUint16(2, 1, true); v.setUint16(4, images.length, true);
  let offset = head;
  images.forEach(({ size, png }, i) => {
    const at = 6 + i * 16;
    out.set([size % 256, size % 256, 0, 0], at);
    v.setUint16(at + 4, 1, true); v.setUint16(at + 6, 32, true);
    v.setUint32(at + 8, png.length, true); v.setUint32(at + 12, offset, true);
    out.set(png, offset);
    offset += png.length;
  });
  return out;
}

/**
 * Finds the best-looking file under `limit` bytes: binary search on quality,
 * then shrink the image and search again. `encode(quality, scale)` returns a Uint8Array.
 */
export async function fitUnder(encode, limit) {
  for (let scale = 1; scale >= 0.1; scale *= 0.75) {
    let lo = 0.3, hi = 0.95, best = null;
    for (let i = 0; i < 6; i++) {
      const quality = (lo + hi) / 2;
      const bytes = await encode(quality, scale);
      if (bytes.length <= limit) { best = { bytes, quality, scale }; lo = quality; } else hi = quality;
    }
    if (best) return best;
  }
  throw new Error('Cannot get the image under that size. Choose a larger limit.');
}
