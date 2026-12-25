/**
 * An AI that runs on this computer, through any program that speaks the common
 * "chat completions" format, such as LM Studio or Ollama. Nothing leaves the computer
 * unless VIDEO_STUDIO_LOCAL_AI_URL points somewhere else.
 */
import { AiError, type AiProvider } from "./provider.ts";

const PLACES = process.env.VIDEO_STUDIO_LOCAL_AI_URL ? [{ name: new URL(process.env.VIDEO_STUDIO_LOCAL_AI_URL).host, url: process.env.VIDEO_STUDIO_LOCAL_AI_URL.replace(/\/+$/, "") }]
  : [{ name: "LM Studio", url: "http://127.0.0.1:1234/v1" }, { name: "Ollama", url: "http://127.0.0.1:11434/v1" }];
const headers = () => ({ "content-type": "application/json", ...(process.env.VIDEO_STUDIO_LOCAL_AI_KEY ? { authorization: `Bearer ${process.env.VIDEO_STUDIO_LOCAL_AI_KEY}` } : {}) });
/** Small computers can take minutes for one answer. */
const TIMEOUT = 15 * 60_000;

export type LocalModel = { id: string; at: string; url: string };
export async function localModels(): Promise<LocalModel[]> {
  const found = await Promise.all(PLACES.map(async ({ name, url }) => {
    try {
      const r = await fetch(`${url}/models`, { headers: headers(), signal: AbortSignal.timeout(2500) });
      if (!r.ok) return [];
      return (((await r.json()) as any).data ?? []).map((m: any) => ({ id: String(m.id), at: name, url }));
    } catch { return []; }
  }));
  // Models that only turn text into numbers can't answer.
  return found.flat().filter((m: LocalModel) => !/embed/i.test(m.id));
}

/** Some models think out loud or wrap their answer; the answer is the last complete object. */
export function readJson(text: string): unknown {
  const t = text.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/```(?:json)?/g, "").trim(), from = t.indexOf("{"), to = t.lastIndexOf("}");
  try { return JSON.parse(from >= 0 && to > from ? t.slice(from, to + 1) : t); } catch { throw new AiError("The AI on this computer didn't give a readable answer. Nothing was changed. A larger model usually does better."); }
}

export function localAi(chosen: () => string | null): AiProvider {
  const pick = async () => { const all = await localModels(), want = chosen(); return all.find((m) => m.id === want) ?? (want ? null : all[0] ?? null); };
  return {
    id: "local", name: process.env.VIDEO_STUDIO_LOCAL_AI_URL && !/^(127\.0\.0\.1|localhost|\[::1\])(:|$)/.test(PLACES[0]!.name) ? `AI at ${PLACES[0]!.name}` : "AI on this computer",
    async check() {
      const m = await pick();
      if (m) return { ready: true, detail: `Uses ${m.id} in ${m.at}.` };
      return { ready: false, detail: (await localModels()).length ? `The model ${chosen()} isn't available any more. Pick another one.` : process.env.VIDEO_STUDIO_LOCAL_AI_URL ? `No AI answered at ${PLACES[0]!.name}.` : "No AI is running on this computer. Open LM Studio or Ollama, load a model and turn on its local server." };
    },
    async complete({ system, prompt, schema, signal, pictures = [] }) {
      const m = await pick();
      if (!m) throw new AiError((await this.check()).detail);
      const limit = AbortSignal.timeout(TIMEOUT), stop = AbortSignal.any([signal, limit]);
      const content = pictures.length ? [...pictures.flatMap((p) => [{ type: "text", text: p.label }, { type: "image_url", image_url: { url: `data:image/jpeg;base64,${p.jpeg.toString("base64")}` } }]), { type: "text", text: prompt }] : prompt;
      const shape = `\n\nAnswer only with JSON that fits this schema:\n${JSON.stringify(schema)}`;
      try {
        // Sent piece by piece, so a slow model isn't mistaken for a dead one.
        const r = await fetch(`${m.url}/chat/completions`, { method: "POST", headers: headers(), signal: stop, body: JSON.stringify({ model: m.id, stream: true, messages: [{ role: "system", content: system + shape }, { role: "user", content }], response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema } } }) });
        if (!r.ok || !r.body) {
          const said = (await r.text().catch(() => "")).slice(0, 300);
          throw new AiError(pictures.length ? `${m.id} couldn't look at the pictures. Pick a model that can see, or use another AI for this step.` : `${m.at} couldn't answer${said ? `: ${said}` : "."}`);
        }
        let text = "", rest = "", problem = "";
        for await (const chunk of r.body.pipeThrough(new TextDecoderStream()) as unknown as AsyncIterable<string>) {
          const lines = (rest + chunk).split("\n");
          rest = lines.pop()!;
          for (const l of lines) {
            if (!l.startsWith("data:") || l.includes("[DONE]")) continue;
            const e = JSON.parse(l.slice(5));
            if (e.error) problem = String(e.error.message ?? e.error);
            text += e.choices?.[0]?.delta?.content ?? "";
          }
        }
        if (problem) throw new AiError(`${m.at} stopped: ${problem.slice(0, 300)}`);
        return readJson(text);
      } catch (e) {
        if (signal.aborted || e instanceof AiError) throw e;
        if (limit.aborted) throw new AiError(`${m.id} took too long to answer. Nothing was changed. A smaller model is quicker.`);
        throw new AiError(`${m.at} stopped answering. Nothing was changed.`);
      }
    },
  };
}
