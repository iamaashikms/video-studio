/** What both clips look like while one takes over from the other. `p` runs from 0 to 1. */
import type { CSSProperties } from "react";
import { random } from "remotion";
import type { Transition } from "../project-schema/index.ts";
import { smooth } from "./Picture.tsx";

export function transitionLook(t: Transition, p: number, frame: number, unit: number, /** The new clip covers the old one completely. */ solid: boolean): { incoming: CSSProperties; outgoing: CSSProperties; cover: { color: string; opacity: number } | null } {
  const e = smooth(p), across = t.direction === "left" || t.direction === "right", sign = t.direction === "left" || t.direction === "up" ? 1 : -1;
  const move = (n: number) => `translate${across ? "X" : "Y"}(${n * sign * 100}%)`;
  const under: CSSProperties = solid ? {} : { opacity: 1 - e };
  switch (t.type) {
    case "fade": return { incoming: { opacity: p }, outgoing: solid ? {} : { opacity: 1 - p }, cover: null };
    case "black": case "white": {
      const swap = t.type === "black" ? 0.5 : 0.2;
      return { incoming: { opacity: p >= swap ? 1 : 0 }, outgoing: { opacity: p < swap ? 1 : 0 }, cover: { color: t.type === "black" ? "#000" : "#fff", opacity: p < swap ? p / swap : 1 - (p - swap) / (1 - swap) } };
    }
    case "slide": return { incoming: { transform: move(1 - e) }, outgoing: solid ? {} : { opacity: 1 - e }, cover: null };
    case "push": return { incoming: { transform: move(1 - e) }, outgoing: { transform: move(-e) }, cover: null };
    case "wipe": {
      const hidden = `${(1 - e) * 100}%`, open = { left: `0 0 0 ${hidden}`, right: `0 ${hidden} 0 0`, up: `${hidden} 0 0 0`, down: `0 0 ${hidden} 0` };
      const shut = `${e * 100}%`, rest = { left: `0 ${shut} 0 0`, right: `0 0 0 ${shut}`, up: `0 0 ${shut} 0`, down: `${shut} 0 0 0` };
      return { incoming: { clipPath: `inset(${open[t.direction]})` }, outgoing: { clipPath: `inset(${rest[t.direction]})` }, cover: null };
    }
    case "zoom": return { incoming: { opacity: e, transform: `scale(${1.35 - 0.35 * e})` }, outgoing: { ...under, transform: `scale(${1 + 0.9 * e})` }, cover: null };
    case "blur": {
      const filter = `blur(${Math.sin(Math.PI * p) * 45 * unit}px)`, transform = `scale(${1 + 0.08 * Math.sin(Math.PI * p)})`;
      return { incoming: { opacity: e, filter, transform }, outgoing: { ...under, filter, transform }, cover: null };
    }
    case "glitch": {
      const k = Math.floor(frame / 2), jump = (random(`j${k}`) - 0.5) * 0.24 * Math.sin(Math.PI * p), next = random(`s${k}`) < p;
      const transform = `translateX(${jump * 100}%) scale(${1 + Math.abs(jump)})`, filter = random(`h${k}`) < 0.4 ? "contrast(1.8) saturate(2) hue-rotate(25deg)" : undefined;
      return { incoming: { opacity: next ? 1 : 0, transform, filter }, outgoing: { opacity: next ? 0 : 1, transform, filter }, cover: null };
    }
  }
}
