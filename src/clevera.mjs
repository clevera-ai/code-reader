// Everything that is sent to Clevera goes through here. Each call proves which repository, branch and workflow is running with
// a signed token from GitHub; there is no shared secret.
import { ReaderError } from "./snapshot.mjs";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Keeps a value out of the run's log, should anything ever print it. */
export const mask = (v) => { if (v && process.env.GITHUB_ACTIONS) process.stdout.write(`::add-mask::${v}\n`); return v; };
export class Refused extends Error { constructor(code, message) { super(message); this.code = code; } }

export async function proof(audience) {
  const { ACTIONS_ID_TOKEN_REQUEST_URL: url, ACTIONS_ID_TOKEN_REQUEST_TOKEN: token } = process.env;
  if (!url || !token) throw new Refused("no_proof", "GitHub gave this run no identity. The workflow file needs `id-token: write` under `permissions`.");
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`${url}&audience=${encodeURIComponent(audience)}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
      if (r.ok) return mask((await r.json()).value);
    } catch { /* retried */ }
    if (i >= 3) throw new Refused("no_proof", "GitHub did not confirm this run's identity. Run the workflow again.");
    await wait(2000 * 2 ** i);
  }
}
export const claims = (jwt) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());

export class Clevera {
  constructor(server, source) {
    const u = new URL(server);
    if (u.protocol !== "https:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1") throw new Refused("bad_server", "The server address must use https.");
    // The proof is made out to this server only, so another one cannot pass it on.
    this.origin = u.origin; this.source = source;
  }
  async call(name, body, tries = 5) {
    for (let i = 0; ; i++) {
      let r = null, j = null;
      try {
        r = await fetch(`${this.origin}/api/code-reader/v1/${name}`, { method: "POST", redirect: "error", headers: { authorization: `Bearer ${await proof(this.origin)}`, "content-type": "application/json", accept: "application/json", "user-agent": "clevera-code-reader" }, body: JSON.stringify({ source: this.source, ...body }), signal: AbortSignal.timeout(120_000) });
        j = await r.json();
      } catch (e) { if (e instanceof Refused) throw e; }
      if (r?.ok && j) return j;
      const again = !r || r.status === 429 || r.status >= 500;
      if (!again || i >= tries - 1) throw new Refused(j?.error ?? "no_answer", j?.message ?? "Clevera did not answer. Run the workflow again later.");
      await wait(Math.min(30_000, 2000 * 2 ** i));
    }
  }
}
/** The AI keys of this run: the customer's own, or Clevera's temporary passes, renewed before they end. */
export class Keys {
  constructor(own, renew) { this.own = own; this.renew = renew; this.now = own ? { openai: own.openai, anthropic: own.anthropic } : null; }
  set(passes) { this.passes = passes; this.now = { openai: mask(passes.openai.token), anthropic: mask(passes.anthropic.token) }; }
  async keepFresh() {
    if (this.own || this.busy || !this.passes) return;
    const ends = Math.min(this.passes.openai.expires_at, this.passes.anthropic.expires_at) * 1000;
    if (ends - Date.now() > 10 * 60_000) return;
    this.busy = true;
    try { this.set((await this.renew()).passes); } catch { this.failed = true; } finally { this.busy = this.failed === true; }
  }
}
export { ReaderError };
