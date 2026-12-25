/** Titles and captions, with their movement. */
import type { CSSProperties, ReactNode } from "react";
import { random, useCurrentFrame, useVideoConfig } from "remotion";
import type { TextClip } from "../project-schema/index.ts";

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const out = (t: number) => 1 - (1 - t) ** 3;
const bounce = (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;

/** A caption with the word being said in its own colour. */
function spoken(clip: TextClip, frame: number): ReactNode {
  const words = clip.words!, now = words.findLastIndex((w) => w.from <= frame);
  let i = -1;
  return clip.text.split(/(\s+)/).map((part, k) => {
    if (!part.trim()) return part;
    i++;
    return <span key={k} style={i === now && frame < (words[i + 1]?.from ?? words[i]!.to + 8) ? { color: clip.highlight! } : undefined}>{part}</span>;
  });
}

export function Text({ clip }: { clip: TextClip }) {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const unit = Math.min(width, height) / 1080;
  const within = (seconds: number) => Math.min(fps * seconds, clip.duration / 3);
  const inP = (seconds: number) => clamp(frame / within(seconds)), outP = clip.exit === "none" ? 0 : clamp((frame - (clip.duration - 1 - within(0.5))) / within(0.5));
  const move: string[] = [], filter: string[] = [];
  let opacity = 1, spacing = clip.spacing, split = 0, x = 0, y = 0;

  if (clip.animation === "rise") { const p = out(clamp(frame / (fps * 0.5))); opacity *= p; y += (1 - p) * 60; }
  if (clip.animation === "pop") { const p = inP(0.4); opacity *= clamp(p * 3); move.push(`scale(${0.5 + 0.5 * bounce(p)})`); }
  if (clip.animation === "slide") { const p = out(inP(0.6)); opacity *= p; x -= (1 - p) * 160; }
  if (clip.animation === "blur") { const p = out(inP(0.9)); opacity *= p; filter.push(`blur(${(1 - p) * 28 * unit}px)`); }
  // Ends at the chosen spacing, so a line that fits never breaks while it spreads.
  if (clip.animation === "stretch") { const p = inP(1); opacity *= p; spacing -= 0.16 * (1 - out(clamp(frame / Math.max(1, clip.duration - 1)))); }
  if (outP > 0) {
    if (clip.exit === "drop") { opacity *= 1 - outP; y += outP ** 2 * 80; }
    if (clip.exit === "shrink") { opacity *= 1 - outP; move.push(`scale(${1 - 0.4 * outP ** 2})`); }
    if (clip.exit === "blur") { opacity *= 1 - outP; filter.push(`blur(${outP * 28 * unit}px)`); }
  }
  const broken = (clip.animation === "glitch" && inP(0.6) < 1 ? 1 - inP(0.6) : 0) + (clip.exit === "glitch" ? outP : 0);
  const k = Math.floor(frame / 2);
  if (broken > 0) { if (random(`v${k}`) < broken * 0.75) opacity = 0; x += (random(`x${k}`) - 0.5) * 160 * broken; split = 14 * broken; }
  if (clip.loop === "shake") { x += (random(`sx${k}`) - 0.5) * 12; y += (random(`sy${k}`) - 0.5) * 12; }
  if (clip.loop === "flicker") opacity *= random(`f${k}`) < 0.16 ? 0.25 + 0.4 * random(`g${k}`) : 1;
  if (clip.loop === "drift") { x += Math.sin(frame / fps * 0.9) * 10; y += Math.sin(frame / fps * 0.63 + 1) * 14; }
  if (clip.loop === "glitch") { const beat = Math.floor(frame / 4), on = random(`b${beat}`) < 0.28; split = Math.max(split, on ? 10 : 3); if (on) { x += (random(`gx${k}`) - 0.5) * 50; move.push(`skewX(${(random(`gs${k}`) - 0.5) * 16}deg)`); } }

  const chars = [...clip.text];
  let content: ReactNode = clip.text;
  if (clip.words && clip.highlight) content = spoken(clip, frame);
  else if (clip.animation === "typewriter") {
    const shown = Math.floor((frame / fps) * 18) + 1;
    content = <>{chars.slice(0, shown).join("")}{shown < chars.length && <span style={{ opacity: 0 }}>{chars.slice(shown).join("")}</span>}</>;
  } else if (clip.animation === "words") {
    const parts = clip.text.split(/(\s+)/), n = parts.filter((s) => s.trim()).length, step = Math.min(fps * 0.22, (clip.duration * 0.5) / n);
    let i = -1;
    content = parts.map((part, j) => { if (!part.trim()) return part; i++; return <span key={j} style={{ opacity: clamp((frame - i * step) / (fps * 0.3)) }}>{part}</span>; });
  }

  const inline: CSSProperties = clip.background
    ? { background: clip.background, padding: "0.12em 0.35em", borderRadius: "0.14em", boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone" }
    : {};
  const shadows = [
    ...(split ? [`${-split * unit}px 0 rgba(255,0,60,.8)`, `${split * unit}px 0 rgba(0,240,255,.8)`] : []),
    ...(clip.shadow ? [`0 ${3 * unit}px ${14 * unit}px rgba(0,0,0,.65)`, `0 ${1 * unit}px ${3 * unit}px rgba(0,0,0,.6)`] : []),
  ];
  const drawn = out(clamp((frame - fps * 0.15) / Math.max(1, within(0.7)))) * (1 - outP);
  const stroke = { position: "absolute", pointerEvents: "none", boxSizing: "border-box" } as const, thick = `${Math.max(3 * unit, clip.size * unit * 0.06)}px`;
  return (
    <div data-clip-id={clip.id} style={{
      position: "relative", pointerEvents: "auto", maxWidth: width * 0.9, whiteSpace: "pre-wrap", overflowWrap: "break-word",
      fontFamily: `"${clip.font}", "Helvetica Neue", sans-serif`, fontSize: clip.size * unit, fontWeight: clip.weight,
      lineHeight: clip.background ? 1.4 : 1.15, color: clip.color, textAlign: clip.align,
      textShadow: shadows.join(", ") || "none", opacity, filter: filter.join(" ") || undefined,
      transform: x || y || move.length ? `translate(${x * unit}px, ${y * unit}px) ${move.join(" ")}` : undefined,
    }}>
      {/* Spacing also follows the last letter; the shift keeps the text centred. */}
      <div style={spacing ? { letterSpacing: `${spacing}em`, transform: clip.align === "center" ? `translateX(${spacing / 2}em)` : undefined } : undefined}><span style={inline}>{content}</span></div>
      {clip.accent === "line" && <span style={{ ...stroke, left: "8%", right: "8%", bottom: "-0.32em", height: thick, background: clip.accentColor, transform: `scaleX(${drawn})` }} />}
      {clip.accent === "bar" && <span style={{ ...stroke, left: "-0.42em", top: "0.06em", bottom: "0.02em", width: thick, background: clip.accentColor, transform: `scaleY(${drawn})`, transformOrigin: "bottom" }} />}
      {clip.accent === "frame" && <span style={{ ...stroke, inset: "-0.3em -0.5em", border: `${thick} solid ${clip.accentColor}`, clipPath: `inset(0 ${(1 - drawn) * 100}% 0 0)` }} />}
    </div>
  );
}
