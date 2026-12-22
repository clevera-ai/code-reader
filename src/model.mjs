// The only place text reaches a model. Luna reads code; Opus 5.5 plans from file names and checks facts, never code.
// No tools, nothing stored, one spend cap, and logs of counts only.
import Anthropic from "@anthropic-ai/sdk";
import { ReaderError } from "./snapshot.mjs";

export const READER = "gpt-6-luna", LEAD = "claude-opus-5-5"; // Opus 5.5 can run without data retention; newer ones keep 30 days
const PRICE = { [READER]: { in: 0.1, cached: 0.01, write: 0.125, out: 0.5 }, [LEAD]: { in: 4, cached: 0.2, write: 5, out: 20 } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export class Models {
  /** `keys`: see Keys in clevera.mjs; read at each call, because passes are renewed during a run. */
  constructor({ keys, capUsd, log = () => {} }) {
    Object.assign(this, { keys, capUsd, log, usd: 0, calls: 0, reserved: 0, used: new Set() });
  }
  async #spend(model, chars, maxOut, fn) {
    const p = PRICE[model], worst = ((chars / 3) * p.write + maxOut * p.out) / 1e6;
    if (this.usd + this.reserved + worst > this.capUsd) throw new ReaderError("cap_reached");
    this.reserved += worst;
    try { return await fn((u) => { const usd = (u.in * p.in + u.cached * p.cached + u.write * p.write + u.out * p.out) / 1e6; this.usd += usd; this.calls++; this.used.add(model); return usd; }); } finally { this.reserved -= worst; }
  }
  /** Luna. `shared`, then `own`, are marked for OpenAI's cache: without the marker nothing is read back from it. */
  read({ system, shared = "", own = "", prompt, schema, effort = "medium", label, maxOut = 32_000 }) {
    return this.#spend(READER, system.length + shared.length + own.length + prompt.length, maxOut, async (bill) => {
      const keep = (text) => ({ type: "input_text", text, prompt_cache_breakpoint: { mode: "explicit" } });
      const t = Date.now(), request = { model: READER, store: false, instructions: system, max_output_tokens: maxOut, reasoning: { effort }, prompt_cache_key: "code-reader", input: [{ role: "user", content: [...(shared ? [keep(shared)] : []), ...(own ? [keep(own)] : []), { type: "input_text", text: prompt }] }], text: { format: { type: "json_schema", name: "facts", strict: true, schema } } };
      let body = JSON.stringify(request), long = 0;
      for (let i = 0; ; i++) {
        let r = null, j = null;
        try { r = await fetch("https://api.openai.com/v1/responses", { method: "POST", headers: { authorization: `Bearer ${this.keys.now.openai}`, "content-type": "application/json" }, body, signal: AbortSignal.timeout(420_000) }); j = await r.json(); } catch { /* network: retried below */ }
        if (j?.usage) { const c = j.usage.input_tokens_details?.cached_tokens ?? 0, w = j.usage.input_tokens_details?.cache_write_tokens ?? 0; const usd = bill({ in: j.usage.input_tokens - c - w, cached: c, write: w, out: j.usage.output_tokens }); this.log({ label, in: j.usage.input_tokens, cached: c, out: j.usage.output_tokens, usd: +usd.toFixed(5), s: Math.round((Date.now() - t) / 1000), status: j.status }); }
        const text = j?.output?.filter((o) => o.type === "message").flatMap((o) => o.content).filter((x) => x.type === "output_text").map((x) => x.text).join("");
        if (r?.ok && j?.status === "completed" && text) { try { return JSON.parse(text); } catch { /* retried */ } }
        if (r && [400, 401, 403, 404].includes(r.status)) { this.log({ label, http: r.status, code: j?.error?.code ?? null, param: j?.error?.param ?? null }); throw new ReaderError("model_unavailable"); }
        this.log({ label, retry: i + 1, http: r?.status ?? "network", code: j?.error?.code ?? j?.incomplete_details?.reason ?? null, s: Math.round((Date.now() - t) / 1000) });
        // Out of room while thinking: once more with less of it. A third try would go the same way.
        if (j?.incomplete_details?.reason === "max_output_tokens") { if (long++) throw new ReaderError("model_unavailable"); body = JSON.stringify({ ...request, reasoning: { effort: "low" } }); continue; }
        if (i >= 4) throw new ReaderError("model_unavailable");
        await wait(Math.min(60_000, (Number(r?.headers.get("retry-after")) || 2 ** i * 2) * 1000 + Math.random() * 1500));
      }
    });
  }
  /** Opus. Gets file names or facts only. */
  think({ system, prompt, schema, effort = "medium", label, maxOut = 24_000 }) {
    return this.#spend(LEAD, system.length + prompt.length, maxOut, async (bill) => {
      const t = Date.now(), k = this.keys.now.anthropic, lead = new Anthropic({ apiKey: this.keys.own ? k : null, authToken: this.keys.own ? null : k, maxRetries: 4 });
      const r = await lead.messages.stream({ model: LEAD, max_tokens: maxOut, system, output_config: { effort, format: { type: "json_schema", schema } }, messages: [{ role: "user", content: prompt }] }).finalMessage();
      const usd = bill({ in: r.usage.input_tokens, cached: r.usage.cache_read_input_tokens ?? 0, write: r.usage.cache_creation_input_tokens ?? 0, out: r.usage.output_tokens });
      this.log({ label, in: r.usage.input_tokens, out: r.usage.output_tokens, usd: +usd.toFixed(4), s: Math.round((Date.now() - t) / 1000), status: r.stop_reason });
      if (r.stop_reason !== "end_turn") throw new ReaderError("model_unavailable");
      return JSON.parse(r.content.filter((b) => b.type === "text").map((b) => b.text).join(""));
    });
  }
}
export async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}
