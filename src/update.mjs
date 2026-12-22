// After the first read: only what changed. Luna picks the facts a change may touch; only their screens are read again.
import { createTwoFilesPatch } from "diff";
import { block, tokens, units } from "./select.mjs";
import { REVIEW, SYSTEM, apply, list, obj, seen, unique } from "./facts.mjs";
import { placeAreas, readUnit } from "./read.mjs";
import { pool } from "./model.mjs";

const TRIAGE = obj({ facts: list({ type: "string" }), units: list({ type: "string" }) });
const chunk = (items, size, max) => { const out = [[]]; let t = 0; for (const x of items) { const s = size(x); if (t + s > max && out.at(-1).length) { out.push([]); t = 0; } out.at(-1).push(x); t += s; } return out; };

export async function updateRead(m, was, now, words, wordsWas, previous, progress) {
  const plan = previous.evidence.plan ?? { product: "", shared: [], skip: [] }, map = units(now, plan), ctx = { files: now, words, plan, map, n: (u) => map.units.indexOf(u) };
  const read = new Set([...map.shared, ...map.units.flatMap((u) => u.files)]), before = new Set(Object.values(previous.evidence.units).flat());
  const changed = [...new Set([...was.keys(), ...now.keys()])].filter((p) => (read.has(p) || before.has(p)) && was.get(p) !== now.get(p));
  const said = [...words].filter(([k, v]) => wordsWas.get(k) !== v).map(([k, v]) => `-${k} = ${wordsWas.get(k) ?? ""}\n+${k} = ${v}`);
  // Screens an earlier reading could not reach (its cap, an outage) are read now.
  const facts = previous.facts, waiting = (previous.evidence.pending ?? []).filter((id) => map.units.some((u) => u.id === id));
  if (!changed.length && !said.length && !waiting.length) return { facts, plan, map, pending: [] };
  const patches = changed.map((p) => createTwoFilesPatch(p, p, was.get(p) ?? "", now.get(p) ?? "", "", "", { context: 4 }).slice(0, 60_000));
  if (said.length) patches.push(`wording\n${said.join("\n").slice(0, 60_000)}`);
  // Moved screens keep their facts; a screen that is gone takes its facts with it.
  const ids = new Set(map.units.map((u) => u.id)), hit = new Set(), touched = new Set(waiting);
  const names = [...ids].join("\n"), factParts = chunk(facts.map((f) => JSON.stringify(seen(f))), tokens, 60_000), diffParts = chunk(patches, tokens, 40_000);
  progress("choosing", 0, 0);
  await pool(diffParts.flatMap((d) => factParts.map((f) => [d, f])), 40, async ([d, f]) => {
    const r = await m.read({ system: SYSTEM, schema: TRIAGE, label: "what does it touch", prompt: `These facts describe the app before a change:\n${f.join("\n")}\n\nScreens (units):\n${names}\n\nThe change:\n${d.join("\n")}\n\nReturn the ids of facts that may now be wrong, or whose wording, labels, values or steps change, and the units where something new may need a fact. A renamed menu item touches every fact whose steps or labels use it. Leave out what the change cannot affect; colours, spacing and refactoring touch nothing.` });
    for (const x of r.facts) hit.add(x); for (const x of r.units) if (ids.has(x)) touched.add(x);
  });
  const fresh = new Set(map.units.filter((u) => u.files.length && !previous.evidence.units[u.id] && u.files.some((p) => changed.includes(p))).map((u) => u.id));
  for (const f of facts) if (hit.has(f.id)) touched.add(f.unit);
  for (const u of map.units) if (u.files.some((p) => changed.includes(p))) touched.add(u.id);
  const gone = new Set(facts.filter((f) => !ids.has(f.unit) && !f.unit.startsWith("(")).map((f) => f.unit));
  for (const g of gone) touched.delete(g);
  const jobs = [...touched], pending = []; let done = 0; progress("reading", 0, jobs.length);
  const results = await pool(jobs, 60, async (id) => {
    const u = map.units.find((x) => x.id === id), mine = facts.filter((f) => f.unit === id);
    try {
      if (u && (fresh.has(id) || !mine.length)) return [id, await readUnit(m, ctx, u)];
      const near = patches.filter((_, i) => i >= changed.length || !u || u.files.includes(changed[i]) || map.shared.includes(changed[i]) || !read.has(changed[i])).join("\n").slice(0, 150_000) + (waiting.includes(id) ? "\nAn earlier change to these files was not looked at and is not shown: compare every fact with the files." : "");
      const r = await m.read({ system: SYSTEM, effort: "high", schema: REVIEW, label: `update ${u ? ctx.n(u) : "area"}`, shared: `Files every screen shares:\n${block(now, map.shared, words)}`, prompt: `${u?.files.length ? `These files, after the change:\n${block(now, u.files, words)}` : "These facts rest on the shared files."}\n\nThe change:\n${near}\n\nFacts written before it:\n${JSON.stringify(mine.map(seen))}\n\nReturn only what the change makes necessary: drop facts that are no longer true, fix those whose wording, steps or values changed, add what is new. Leave every other fact out of your answer. Do not add a fact that repeats one above, or one of these, which are being corrected separately:\n${JSON.stringify(facts.filter((f) => hit.has(f.id) && f.unit !== id).map((f) => f.statement).slice(0, 300))}` });
      return [id, apply(mine, r, id)];
    } catch { pending.push(id); return null; } finally { progress("reading", ++done, jobs.length); }
  });
  const next = new Map(results.filter(Boolean)), old = new Set(facts.map((f) => f.id));
  const kept = facts.filter((f) => !next.has(f.unit) && !gone.has(f.unit));
  // Known facts first, so a new one that repeats a known one is the one left out.
  const all = [...kept, ...[...next.values()].flat()];
  return { facts: await placeAreas(m, unique([...all.filter((f) => old.has(f.id)), ...all.filter((f) => !old.has(f.id))]), old), plan, map, pending };
}
