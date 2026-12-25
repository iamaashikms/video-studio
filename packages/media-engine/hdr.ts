/**
 * HDR to standard colour without Apple's video chip, as a colour table (LUT)
 * for FFmpeg's `lut3d` filter, which every FFmpeg has.
 */
const SIZE = 65;
type Rgb = [number, number, number];

/** What macOS makes of 16 even steps of grey (0-255). Measured with `scale_vt`, so footage looks the same on every system. */
const HLG_GREYS = [0, 11, 28, 42, 56, 69, 80, 91, 102, 115, 131, 148, 169, 194, 222, 253];
const PQ_GREYS = [0, 10, 23, 39, 59, 86, 118, 159, 205, 236, 251, 253, 253, 253, 253, 253];

const A = 0.17883277, B = 0.28466892, C = 0.55991073;
const hlg = {
  toLight: (e: number) => (e <= 0.5 ? (e * e) / 3 : (Math.exp((e - C) / A) + B) / 12),
  toSignal: (l: number) => (l <= 1 / 12 ? Math.sqrt(3 * l) : A * Math.log(12 * l - B) + C),
  greys: HLG_GREYS,
};
const M1 = 2610 / 16384, M2 = (2523 / 4096) * 128, C1 = 3424 / 4096, C2 = (2413 / 4096) * 32, C3 = (2392 / 4096) * 32;
const pq = {
  toLight: (e: number) => { const p = e ** (1 / M2); return (Math.max(0, p - C1) / (C2 - C3 * p)) ** (1 / M1); },
  toSignal: (l: number) => { const p = l ** M1; return ((C1 + C2 * p) / (1 + C3 * p)) ** M2; },
  greys: PQ_GREYS,
};

/** From the wide BT.2020 colours to ordinary BT.709. */
const narrow = ([r, g, b]: Rgb): Rgb => [1.6605 * r - 0.5876 * g - 0.0728 * b, -0.1246 * r + 1.1329 * g - 0.0083 * b, -0.0182 * r - 0.1006 * g + 1.1187 * b];

/** One colour, 0 to 1 in and out. */
export function toStandard(color: Rgb, transfer: "hlg" | "pq"): Rgb {
  const { toLight, toSignal, greys } = transfer === "pq" ? pq : hlg;
  return narrow(color.map(toLight) as Rgb).map((l) => {
    const at = toSignal(Math.min(1, Math.max(0, l))) * 15, i = Math.min(14, Math.max(0, Math.floor(at)));
    return Math.min(1, Math.max(0, (greys[i]! + (greys[i + 1]! - greys[i]!) * (at - i)) / 255));
  }) as Rgb;
}

/** The whole table in the common `.cube` format. */
export function hdrCube(transfer: "hlg" | "pq"): string {
  const lines = [`LUT_3D_SIZE ${SIZE}`], n = SIZE - 1;
  for (let b = 0; b < SIZE; b++) for (let g = 0; g < SIZE; g++) for (let r = 0; r < SIZE; r++) lines.push(toStandard([r / n, g / n, b / n], transfer).map((v) => v.toFixed(5)).join(" "));
  return `${lines.join("\n")}\n`;
}
