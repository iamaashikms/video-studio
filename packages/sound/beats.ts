/**
 * Finds the beat of a piece of music from raw samples: where the sound suddenly
 * gets stronger, how often that repeats, and the evenly spaced beats that fit best.
 */
export const BEAT_RATE = 11025;
const WIN = 512, HOP = 110;

/** Strength of new sound per step of HOP samples (about 10 ms): over all pitches, and in the bass alone. */
function onsets(pcm: Float32Array): [Float32Array, Float32Array] {
  const n = Math.max(0, Math.floor((pcm.length - WIN) / HOP) + 1), out = new Float32Array(n), bass = new Float32Array(n), half = WIN / 2;
  const re = new Float32Array(WIN), im = new Float32Array(WIN);
  let last = new Float32Array(half), mag = new Float32Array(half);
  const win = Float32Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WIN));
  const cos = Float32Array.from({ length: half }, (_, i) => Math.cos((2 * Math.PI * i) / WIN)), sin = Float32Array.from({ length: half }, (_, i) => -Math.sin((2 * Math.PI * i) / WIN));
  const bits = Math.log2(WIN), rev = Uint16Array.from({ length: WIN }, (_, i) => { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); return r; });
  for (let f = 0; f < n; f++) {
    for (let i = 0; i < WIN; i++) { re[rev[i]!] = pcm[f * HOP + i]! * win[i]!; im[i] = 0; }
    for (let size = 2; size <= WIN; size *= 2) for (let i = 0; i < WIN; i += size) for (let j = 0; j < size / 2; j++) {
      const k = (j * WIN) / size, a = i + j, b = a + size / 2;
      const tr = re[b]! * cos[k]! - im[b]! * sin[k]!, ti = re[b]! * sin[k]! + im[b]! * cos[k]!;
      re[b] = re[a]! - tr; im[b] = im[a]! - ti; re[a] = re[a]! + tr; im[a] = im[a]! + ti;
    }
    let sum = 0, low = 0;
    for (let i = 1; i < half; i++) { mag[i] = Math.log1p(20 * Math.hypot(re[i]!, im[i]!)); const more = Math.max(0, mag[i]! - last[i]!); sum += more; if (i < 9) low += more; }
    out[f] = f ? sum : 0; bass[f] = f ? low : 0;
    [last, mag] = [mag, last];
  }
  return [out, bass];
}

/** How much each moment stands out from the second around it, so loud and quiet passages count alike. */
function standOut(raw: Float32Array, step: number): Float32Array | null {
  const n = raw.length, reach = Math.round(0.5 / step), out = new Float32Array(n);
  let sum = 0;
  for (let i = 0; i < Math.min(n, reach); i++) sum += raw[i]!;
  for (let i = 0; i < n; i++) {
    if (i + reach < n) sum += raw[i + reach]!;
    if (i - reach - 1 >= 0) sum -= raw[i - reach - 1]!;
    out[i] = Math.max(0, raw[i]! - sum / (Math.min(n - 1, i + reach) - Math.max(0, i - reach) + 1));
  }
  const spread = Math.sqrt(out.reduce((a, v) => a + v * v, 0) / n);
  return spread < 1e-3 ? null : out.map((v) => v / spread);
}

export function findBeats(pcm: Float32Array): { bpm: number | null; beats: number[]; strong: number } {
  const none = { bpm: null, beats: [], strong: 0 }, [all, bass] = onsets(pcm), n = all.length, step = HOP / BEAT_RATE;
  if (n * step < 4) return none;
  // The beat is usually carried by drums and bass; hi-hats between beats would mislead.
  const [a, b] = [standOut(all, step), standOut(bass, step)];
  if (!a) return none;
  const env = a.map((v, i) => (v + (b ? 2 * b[i]! : 0)) / (b ? 3 : 1));

  // How well the pattern matches itself after each possible beat length, preferring ordinary tempos.
  const match = (lag: number) => { let s = 0; for (let i = lag; i < n; i++) s += env[i]! * env[i - lag]!; return s / (n - lag); };
  const low = Math.floor(60 / 185 / step), high = Math.min(Math.ceil(60 / 55 / step), n >> 1);
  const scores = Array.from({ length: high - low + 1 }, (_, k) => {
    const lag = low + k, bpm = 60 / (lag * step);
    return (match(lag) + 0.5 * match(Math.min(n - 1, lag * 2))) * Math.exp(-0.5 * (Math.log2(bpm / 115) / 0.9) ** 2);
  });
  const period = low + scores.indexOf(Math.max(...scores));

  // The chain of beats that hits the strongest onsets while keeping an even pace.
  const score = new Float32Array(n), back = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    let best = 0;
    for (let lag = Math.round(period * 0.6); lag <= Math.round(period * 1.6) && lag <= i; lag++) {
      const s = score[i - lag]! - 60 * Math.log(lag / period) ** 2;
      if (s > best) { best = s; back[i] = i - lag; }
    }
    score[i] = env[i]! + best;
  }
  let at = n - 1;
  for (let i = Math.max(0, n - period - 1); i < n; i++) if (score[i]! > score[at]!) at = i;
  const chain: number[] = [];
  for (; at >= 0; at = back[at]!) chain.unshift(at);
  const hit = (i: number) => Math.max(env[i - 2] ?? 0, env[i - 1] ?? 0, env[i]!, env[i + 1] ?? 0, env[i + 2] ?? 0);
  // Beats must stand out from the rest; a drone or speech has no beat to cut to.
  const strength = chain.reduce((a, i) => a + hit(i), 0) / chain.length, landed = chain.filter((i) => hit(i) > 1).length / chain.length;
  const near = Math.max(...[-2, -1, 0, 1, 2].map((d) => match(period + d))) / match(0);
  // Measured: rhythms repeat at 0.6 and up, speech and noise stay below 0.4.
  if (near < 0.48 || chain.length < 6 || strength < 1.6 || landed < 0.5) return none;
  while (chain.length && hit(chain[0]!) < 0.5) chain.shift();
  const beats = chain.map((i) => Math.round(((i * HOP + WIN * 0.62) / BEAT_RATE) * 1000) / 1000);
  const phases = [0, 1, 2, 3].map((k) => { const v = chain.filter((_, i) => i % 4 === k).map(hit); return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length); });
  const gaps = beats.slice(1).map((b, i) => b - beats[i]!);
  return { bpm: Math.round((60 / (gaps.reduce((a, b) => a + b, 0) / gaps.length)) * 10) / 10, beats, strong: phases.indexOf(Math.max(...phases)) };
}
