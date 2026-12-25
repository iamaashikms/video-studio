/** What all agents share: reporting real steps, and asking an AI for an answer that is checked before it is used. */
import { z } from "zod";
import { EditError } from "../timeline-engine/index.ts";
import type { AiProvider, Picture } from "./provider.ts";

export type TaskEvent = { type: "task"; id: string; agent: string; label: string; status: "waiting" | "running" | "completed" | "skipped" | "failed"; detail: string | null };
export type Emit = (e: TaskEvent) => void;

/** Reports a step when it really starts and really ends. `work` returns its value and a short result to show. */
export async function task<T>(emit: Emit, signal: AbortSignal, id: string, agent: string, label: string, work: () => Promise<[T, string | null]> | [T, string | null]): Promise<T> {
  emit({ type: "task", id, agent, label, status: "running", detail: null });
  try {
    signal.throwIfAborted();
    const [value, detail] = await work();
    emit({ type: "task", id, agent, label, status: "completed", detail });
    return value;
  } catch (e) {
    emit({ type: "task", id, agent, label, status: "failed", detail: signal.aborted ? "Stopped" : (e as Error).message });
    throw e;
  }
}

/** Claude Code rejects a schema that names its JSON Schema version. */
export const jsonSchema = (type: z.ZodType) => { const { $schema: _version, ...schema } = z.toJSONSchema(type); return schema; };

/** Asks, checks the answer, and gives the AI one chance to correct itself. `check` throws an EditError saying what is wrong. */
export async function askChecked<T, R>(provider: AiProvider, type: z.ZodType<T>, request: { system: string; prompt: string; signal: AbortSignal; pictures?: Picture[]; careful?: boolean }, check: (answer: T) => R): Promise<R> {
  let correction = "";
  for (let attempt = 1; ; attempt++) {
    const raw = await provider.complete({ ...request, prompt: request.prompt + correction, schema: jsonSchema(type) });
    let problem: string;
    const parsed = type.safeParse(raw);
    if (parsed.success) {
      try { return check(parsed.data); } catch (e) { if (!(e instanceof EditError)) throw e; problem = e.message; }
    } else problem = `${parsed.error.issues[0]?.path.join(".")}: ${parsed.error.issues[0]?.message}`;
    if (attempt === 2) throw new EditError(`The AI's answer couldn't be used. ${problem}`);
    correction = `\n\n<problem>\nYour previous answer was ${JSON.stringify(raw)}\nIt can't be used: ${problem}\nGive a complete corrected answer.\n</problem>`;
  }
}
