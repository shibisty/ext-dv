// Windows BMP (8-bit palette or 24/32-bit, bottom-up or top-down) → RGBA
export function decodeBmp(u8: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8[0] !== 0x42 || u8[1] !== 0x4d) throw new Error('not a BMP');
  const off = dv.getUint32(10, true), hs = dv.getUint32(14, true);
  const width = dv.getInt32(18, true), h0 = dv.getInt32(22, true), bpp = dv.getUint16(28, true);
  const height = Math.abs(h0), flip = h0 > 0;
  const ncol = dv.getUint32(46, true) || (bpp <= 8 ? 1 << bpp : 0);
  const pal = 14 + hs;
  const stride = Math.ceil((width * bpp) / 32) * 4;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = off + (flip ? height - 1 - y : y) * stride;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (bpp === 8) {
        const i = u8[row + x]!; const q = pal + Math.min(i, ncol - 1) * 4;
        rgba[o] = u8[q + 2]!; rgba[o + 1] = u8[q + 1]!; rgba[o + 2] = u8[q]!;
      } else { const q = row + x * (bpp >> 3); rgba[o] = u8[q + 2]!; rgba[o + 1] = u8[q + 1]!; rgba[o + 2] = u8[q]!; }
      rgba[o + 3] = 255;
    }
  }
  return { width, height, rgba };
}
