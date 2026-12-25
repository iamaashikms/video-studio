/** Reads .cube colour files (LUTs), the format shared by Resolve, Premiere and most free look packs. */
export type Cube = { size: number; /** r, g, b, a per point, red changing fastest. */ data: Float32Array };

export function parseCube(text: string): Cube {
  const bad = (why: string) => new Error(`This LUT can't be used: ${why}.`);
  let size = 0, line = 0, min = [0, 0, 0], max = [1, 1, 1];
  const values: number[] = [];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const s = raw.trim();
    if (!s || s.startsWith("#") || s.startsWith("TITLE")) continue;
    const parts = s.split(/\s+/), n = parts.slice(1).map(Number);
    if (parts[0] === "LUT_3D_SIZE") size = n[0]!;
    else if (parts[0] === "LUT_1D_SIZE") line = n[0]!;
    else if (parts[0] === "DOMAIN_MIN") min = n;
    else if (parts[0] === "DOMAIN_MAX") max = n;
    else if (parts[0] === "LUT_3D_INPUT_RANGE" || parts[0] === "LUT_1D_INPUT_RANGE") { min = [n[0]!, n[0]!, n[0]!]; max = [n[1]!, n[1]!, n[1]!]; }
    else if (/^[A-Z]/.test(s)) continue;
    else {
      const v = parts.map(Number);
      if (v.length < 3 || v.slice(0, 3).some((x) => !Number.isFinite(x))) throw bad("it has a line that isn't a colour");
      values.push(v[0]!, v[1]!, v[2]!);
      if (values.length > 65 ** 3 * 3) throw bad("it is too large");
    }
  }
  if (size && line) throw bad("it combines two kinds of table");
  if (min.some((v) => Math.abs(v) > 1e-6) || max.some((v) => Math.abs(v - 1) > 1e-6)) throw bad("it is made for camera footage with a wider range");
  const points = values.length / 3;
  if (line) {
    if (!Number.isInteger(line) || line < 2 || points !== line) throw bad("the number of colours doesn't match its size");
    // One curve per channel, turned into the same kind of table.
    const at = (x: number, ch: number) => { const p = x * (line - 1), i = Math.min(line - 2, Math.floor(p)); return values[i * 3 + ch]! + (values[(i + 1) * 3 + ch]! - values[i * 3 + ch]!) * (p - i); };
    size = 33;
    const data = new Float32Array(size ** 3 * 4);
    for (let i = 0; i < size ** 3; i++) data.set([at((i % size) / 32, 0), at((Math.floor(i / size) % size) / 32, 1), at(Math.floor(i / size / size) / 32, 2), 1], i * 4);
    return { size, data };
  }
  if (!Number.isInteger(size) || size < 2 || size > 65) throw bad(size ? "its size isn't supported" : "it isn't a .cube file");
  if (points !== size ** 3) throw bad("the number of colours doesn't match its size");
  const data = new Float32Array(points * 4);
  for (let i = 0; i < points; i++) data.set([values[i * 3]!, values[i * 3 + 1]!, values[i * 3 + 2]!, 1], i * 4);
  return { size, data };
}
