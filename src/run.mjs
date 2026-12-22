// One reading, from a commit to facts that may leave the run.
import { ReaderError } from "./snapshot.mjs";
import { wording } from "./select.mjs";
import { hideAll } from "./scan.mjs";
import { firstRead } from "./read.mjs";
import { updateRead } from "./update.mjs";
import { gate } from "./check.mjs";
import { clean, hashOf } from "./facts.mjs";

/** Wording is taken out and secrets are hidden before anything else sees the files. */
export function prepare(snap) {
  const words = wording(snap.files), hidden = hideAll(snap.files);
  for (const [k, v] of words) if (/\[hidden\]/.test(v)) words.delete(k);
  return { ...snap, words, hidden };
}
/** `was`: null for a first read, else { snap, facts, notes } of the commit read before. */
export async function readCode(m, { commit, snap, was, progress }) {
  const t0 = Date.now(), now = prepare(snap);
  if (!now.files.size) throw new ReaderError("nothing_to_read");
  let r, prev = null;
  if (was) {
    const old = prepare(was.snap);
    prev = new Map(was.facts.map((f) => [f.id, f]));
    const facts = was.facts.map((f) => ({ id: f.id, ...clean(f), unit: was.notes.facts[f.id]?.unit ?? "(shared shell)", files: was.notes.facts[f.id]?.files ?? [] }));
    r = await updateRead(m, old.files, now.files, now.words, old.words, { facts, evidence: was.notes }, progress);
  } else r = await firstRead(m, now.files, now.words, progress);
  // Facts already released are not judged again unless they changed.
  const same = (f) => prev?.get(f.id)?.hash === hashOf(f);
  const g = gate(r.facts.filter((f) => !same(f)), now.files, [...now.words.values()]), leave = [...r.facts.filter(same), ...g.out];
  const facts = leave.map((f) => ({ id: f.id, ...clean(f), hash: hashOf(f) })), ids = new Set(facts.map((f) => f.id));
  const readFiles = new Set([...r.map.shared, ...r.map.units.flatMap((u) => u.files)]);
  return {
    // Stays in the run, or leaves it locked (seal.mjs).
    notes: { plan: r.plan, pending: r.pending, units: Object.fromEntries(r.map.units.map((u) => [u.id, u.files.length ? u.files : r.map.shared])), facts: Object.fromEntries(leave.map((f) => [f.id, { unit: f.unit, files: f.files.filter((p) => now.files.has(p)) }])) },
    blocked: g.blocked,
    result: {
      kind: was ? "update" : "first", commit, facts,
      changes: { added: facts.filter((f) => !prev?.has(f.id)).map((f) => f.id), changed: facts.filter((f) => prev?.has(f.id) && prev.get(f.id).hash !== f.hash).map((f) => f.id), removed: [...(prev?.keys() ?? [])].filter((id) => !ids.has(id)) },
      receipt: { files_total: now.total, files_read: readFiles.size, files_skipped: now.total - readFiles.size, secrets_hidden: now.hidden, facts_blocked: g.blocked.length, complete: r.pending.length === 0, not_read: r.pending.length, models: [...m.used], usd: +m.usd.toFixed(4), seconds: Math.round((Date.now() - t0) / 1000) },
    },
  };
}
