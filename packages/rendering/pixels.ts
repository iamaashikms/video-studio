/** Colour, LUT and film effects on the graphics card. One shared context serves every clip, because browsers allow only a few. */
import type { Effects, Grade } from "../project-schema/index.ts";
import type { Cube } from "../looks/cube.ts";

const SHADER = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 at; out vec4 result;
uniform sampler2D picture; uniform sampler3D lut; uniform float lutSize, lutStrength;
uniform float exposure, warmth, tint, contrast, shadows, highlights, fade, saturation;
uniform float vignette, grain, glitch, vhs, flicker, seed, aspect;
float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
void main() {
  vec2 uv = at;
  float split = 0.0;
  if (glitch > 0.0) {
    float beat = floor(seed / 3.0), row = floor(uv.y * (6.0 + 20.0 * hash(vec2(beat, 3.0))));
    float burst = step(1.0 - 0.75 * glitch, hash(vec2(beat, 7.0)));
    float torn = step(1.0 - 0.45 * glitch, hash(vec2(row, beat)));
    uv.x += burst * torn * (hash(vec2(row, beat + 5.0)) - 0.5) * 0.25 * glitch;
    split += (0.003 + 0.02 * burst) * glitch;
  }
  if (vhs > 0.0) {
    float line = floor(uv.y * 480.0);
    uv.x += (hash(vec2(line, seed)) - 0.5) * 0.004 * vhs + 0.003 * vhs * sin(uv.y * 9.0 + seed * 0.13);
    float band = fract(seed * 0.006), near = smoothstep(0.05, 0.0, abs(uv.y - band));
    uv.x += near * 0.03 * vhs * (hash(vec2(line, seed + 9.0)) - 0.2);
    split += 0.003 * vhs;
  }
  uv = clamp(uv, 0.0, 1.0);
  vec4 source = texture(picture, uv);
  vec3 c = source.rgb;
  if (split > 0.0) { c.r = texture(picture, clamp(uv + vec2(split, 0.0), 0.0, 1.0)).r; c.b = texture(picture, clamp(uv - vec2(split, 0.0), 0.0, 1.0)).b; }

  c *= exp2(exposure * 1.5 / 2.2);
  c *= vec3(1.0 + 0.2 * warmth, 1.0 - 0.15 * tint, 1.0 - 0.2 * warmth);
  c = (c - 0.5) * (1.0 + contrast * (contrast > 0.0 ? 0.9 : 0.6)) + 0.5;
  float l = clamp(luma(c), 0.0, 1.0);
  c += shadows * 0.5 * l * (1.0 - l) * (1.0 - l) * 2.0 + highlights * 0.5 * l * l * (1.0 - l * 0.5);
  c = c * (1.0 - 0.22 * fade) + 0.14 * fade;
  c = clamp(mix(vec3(luma(c)), c, 1.0 + saturation), 0.0, 1.0);
  if (lutSize > 0.0) c = mix(c, clamp(texture(lut, (c * (lutSize - 1.0) + 0.5) / lutSize).rgb, 0.0, 1.0), lutStrength);

  if (vhs > 0.0) {
    c = mix(c, vec3(luma(c)), 0.25 * vhs);
    c *= 1.0 - 0.22 * vhs * step(0.5, fract(at.y * 240.0));
    c += step(1.0 - 0.0025 * vhs, hash(vec2(floor(at.x * 60.0), floor(at.y * 480.0) + seed * 7.0))) * 0.5 * vhs;
  }
  // The same grain size whether this is a small preview copy or the full-quality file.
  if (grain > 0.0) { vec2 cell = floor(at * vec2(aspect, 1.0) * 900.0); c += (hash(cell + seed * 13.7) - 0.5) * 0.38 * grain * (1.0 - 0.6 * luma(c)); }
  if (vignette > 0.0) { vec2 d = (at - 0.5) * vec2(min(aspect, 1.0) * 0.35 + 0.65, 1.0); c *= mix(1.0, smoothstep(0.85, 0.18, length(d) * 1.15), vignette); }
  c *= 1.0 - flicker * 0.4 * hash(vec2(floor(seed / 2.0), 1.0));
  result = vec4(clamp(c, 0.0, 1.0), source.a);
}`;
const VERTEX = `#version 300 es
in vec2 corner; out vec2 at;
void main() { at = vec2(corner.x, 1.0 - corner.y); gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0); }`;

type Engine = { gl: WebGL2RenderingContext; canvas: HTMLCanvasElement; at: (name: string) => WebGLUniformLocation | null; luts: Map<Cube, WebGLTexture>; empty: WebGLTexture };
let engine: Engine | null = null;

function start(): Engine {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: false, antialias: false, depth: false });
  if (!gl) throw new Error("This browser can't use the graphics card, which colour and effects need.");
  const program = gl.createProgram()!;
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, SHADER]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, code); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`Colour program: ${gl.getShaderInfoLog(s)}`);
    gl.attachShader(program, s);
  }
  gl.linkProgram(program); gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(corner); gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const smooth = (target: number) => { for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(target, k, gl.LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(target, k, gl.CLAMP_TO_EDGE); };
  gl.activeTexture(gl.TEXTURE1);
  const empty = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_3D, empty); smooth(gl.TEXTURE_3D);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); smooth(gl.TEXTURE_2D);
  const at = (name: string) => gl.getUniformLocation(program, name);
  gl.uniform1i(at("picture"), 0); gl.uniform1i(at("lut"), 1);
  canvas.addEventListener("webglcontextlost", () => { engine = null; });
  return { gl, canvas, at, luts: new Map(), empty };
}

function lutTexture(e: Engine, cube: Cube): WebGLTexture {
  const { gl } = e;
  let t = e.luts.get(cube);
  if (t) { gl.bindTexture(gl.TEXTURE_3D, t); return t; }
  t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_3D, t);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, cube.size, cube.size, cube.size, 0, gl.RGBA, gl.FLOAT, cube.data);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
  e.luts.set(cube, t);
  return t;
}

export type Source = HTMLVideoElement | HTMLImageElement;
const PIXEL_EFFECTS = ["vignette", "grain", "glitch", "vhs", "flicker"] as const;
const GRADES = ["exposure", "warmth", "tint", "contrast", "shadows", "highlights", "fade", "saturation"] as const;
export const needsPixels = (g: Grade, e: Effects) => !!g.lut || GRADES.some((k) => g[k] !== 0) || PIXEL_EFFECTS.some((k) => e[k] > 0);

/** Draws one picture onto `target`. Returns false when the picture isn't loaded yet. */
export function paint(target: HTMLCanvasElement, source: Source, grade: Grade, effects: Effects, cube: Cube | null, frame: number): boolean {
  const video = "videoWidth" in source, w0 = video ? source.videoWidth : source.naturalWidth, h0 = video ? source.videoHeight : source.naturalHeight;
  if (!w0 || !h0 || (video ? source.readyState < 2 : !source.complete)) return false;
  const e = (engine ??= start()), { gl, canvas } = e;
  const k = Math.min(1, 4096 / Math.max(w0, h0)), w = Math.round(w0 * k), h = Math.round(h0 * k);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  if (target.width !== w || target.height !== h) { target.width = w; target.height = h; }
  gl.viewport(0, 0, w, h);
  gl.activeTexture(gl.TEXTURE0);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.activeTexture(gl.TEXTURE1);
  if (cube) lutTexture(e, cube); else gl.bindTexture(gl.TEXTURE_3D, e.empty);
  const set = (name: string, v: number) => gl.uniform1f(e.at(name), v);
  for (const n of GRADES) set(n, grade[n]);
  for (const n of PIXEL_EFFECTS) set(n, effects[n]);
  set("lutSize", cube?.size ?? 0); set("lutStrength", grade.lutStrength); set("seed", frame % 5000); set("aspect", w / h);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  const out = target.getContext("2d")!;
  out.clearRect(0, 0, w, h);
  out.drawImage(canvas, 0, 0);
  return true;
}
