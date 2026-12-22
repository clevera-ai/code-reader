// The run itself: prove who we are to Clevera, read the code here, send back facts.
import { appendFileSync } from "node:fs";
import { ReaderError, fromGitHub, treeOf } from "./src/snapshot.mjs";
import { units } from "./src/select.mjs";
import { Models } from "./src/model.mjs";
import { Clevera, Keys, Refused, claims, mask, proof } from "./src/clevera.mjs";
import { open, seal } from "./src/seal.mjs";
import { prepare, readCode } from "./src/run.mjs";

const env = process.env, say = (t) => console.log(t);
const summary = (t) => { if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${t}\n`); };
const repo = String(env.GITHUB_REPOSITORY_ID ?? ""), commit = String(env.GITHUB_SHA ?? ""), token = env.GITHUB_TOKEN;
const WHY = {
  fetch_refused: "GitHub did not hand over the code. Check that the workflow file has `contents: read` under `permissions`, then run it again.",
  too_large: "This repository is larger than the reader accepts.",
  nothing_to_read: "No app screens or product code were found in this repository.",
  cap_reached: "The spending limit for one reading was reached before anything could be read.",
  model_unavailable: "The AI provider did not answer. Run the workflow again later. With your own keys, check that both work and have credit.",
};
const STAGES = { fetching: "Getting the code", choosing: "Choosing what to read", reading: "Reading", checking: "Checking the facts" };

async function preview() {
  const now = prepare(await fromGitHub(repo, commit, token)), map = units(now.files, { shared: [], skip: [] });
  const files = [...new Set([...map.shared, ...map.units.flatMap((u) => u.files)])].sort();
  say(`${files.length} of ${now.total} files would be read. ${now.hidden} secrets would be hidden. Nothing was sent anywhere.`);
  summary(`### What Clevera would read\n\n${files.length} of ${now.total} files. A real run may leave some out. Nothing was sent anywhere.\n\n<details><summary>Files</summary>\n\n${files.slice(0, 8000).map((f) => `- \`${f}\``).join("\n")}\n\n</details>`);
  const c = claims(await proof("preview"));
  say(`This run can prove: ${["repository", "repository_id", "repository_owner_id", "ref", "sha", "event_name", "job_workflow_ref", "job_workflow_sha", "runner_environment", "run_id", "run_attempt"].map((k) => `${k}=${c[k]}`).join(" ")}`);
}

let clevera = null, reading = null, m = null, over = false;
async function read() {
  const own = env.OPENAI_API_KEY || env.ANTHROPIC_API_KEY ? { openai: env.OPENAI_API_KEY, anthropic: env.ANTHROPIC_API_KEY } : null;
  if (own && !(own.openai && own.anthropic)) throw new Refused("half_keys", "Add both secrets, OPENAI_API_KEY and ANTHROPIC_API_KEY, or neither.");
  clevera = new Clevera(env.CLEVERA_SERVER, env.CLEVERA_SOURCE);
  const job = await clevera.call("start", { commit, keys: own ? "own" : "clevera", version: "1.0.0" });
  if (job.skip) { say(job.message); summary(job.message); return; }
  reading = job.reading;
  const keys = new Keys(own, () => clevera.call("passes", { reading }));
  if (!own) keys.set(job.passes);
  m = new Models({ keys, capUsd: job.caps.first });

  const at = { stage: "fetching", done: 0, total: 0 }; let shown = "";
  const progress = (stage, done, total) => { Object.assign(at, { stage, done, total }); const line = total ? `${STAGES[stage]}: ${Math.floor((done / total) * 10) * 10}%` : STAGES[stage]; if (line !== shown) say(shown = line); };
  const beat = async () => {
    if (over) return;
    void keys.keepFresh();
    try { const r = await clevera.call("progress", { reading, ...at, usd: +m.usd.toFixed(4) }, 1); if (r.stop && !over) { over = true; say("Stopped from Clevera."); process.exit(0); } } catch (e) { if (e.code === "reading_over" && !over) { over = true; say(e.message); process.exit(1); } }
  };
  const timer = setInterval(beat, 20_000);
  try {
    progress("fetching", 0, 0); void beat();
    const [snap, tree] = await Promise.all([fromGitHub(repo, commit, token), treeOf(repo, commit, token)]);
    let was = null;
    if (job.kind === "update" && job.previous) {
      try { const notes = open(job.previous.sealed, await treeOf(repo, job.from_commit, token)); if (notes) was = { notes, facts: job.previous.facts, snap: await fromGitHub(repo, job.from_commit, token) }; } catch (e) { if (!(e instanceof ReaderError)) throw e; }
      if (!was) say("The last commit Clevera read is no longer available, so everything is read again.");
    }
    if (was) m.capUsd = job.caps.update;
    const { result, notes } = await readCode(m, { commit, snap, was, progress });
    const done = await clevera.call("result", { reading, result: { ...result, sealed: seal(notes, tree) } });
    over = true;
    const c = result.changes, r = result.receipt, text = `${was ? `${c.added.length} new, ${c.changed.length} changed and ${c.removed.length} removed facts` : `${result.facts.length} facts`} from ${r.files_read} files. ${r.secrets_hidden} secrets were hidden and ${r.facts_blocked} facts were held back by the safety check.${r.complete ? "" : ` ${r.not_read} parts were not reached and are read next time.`}`;
    say(text); summary(`### Clevera read this commit\n\n${text}\n\n[Review the facts in Clevera](${done.url})`);
  } finally { clearInterval(timer); }
}
const fail = async (code) => { if (!reading || over) return; over = true; await clevera.call("failed", { reading, code, usd: +(m?.usd ?? 0).toFixed(4) }, 2).catch(() => {}); };
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, async () => { await fail("stopped"); process.exit(1); });

try {
  for (const k of [env.OPENAI_API_KEY, env.ANTHROPIC_API_KEY]) mask(k);
  await (env.CLEVERA_PREVIEW === "true" ? preview() : read());
} catch (e) {
  // Our own words and a code only: an error's text could quote source.
  const code = e instanceof ReaderError || e instanceof Refused ? e.code : "internal", text = e instanceof Refused ? e.message : WHY[code] ?? "Something went wrong in the reader. Run the workflow again; if it repeats, write to support@clevera.ai.";
  await fail(e instanceof ReaderError ? code : "internal");
  say(`::error title=Clevera (${code})::${text}`); summary(`### Clevera could not finish\n\n${text} (\`${code}\`)`);
  process.exitCode = 1;
}
