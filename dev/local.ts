/**
 * A real reading of a clone on this computer, with your own AI key. Nothing is sent to Clevera; the facts and all answers of the models end in a folder.
 * This costs money: CAP_USD is the most it may cost (5 by default).
 *
 *   OPENAI_API_KEY=… node dev/local.ts <clone> <commit> <folder for the result> [<folder of an earlier one>]
 *
 * With an earlier result it is an update: only what changed since then is read. With ONLY=<folder>,<folder> only units with a
 * file in one of these are read, to try something out; the rules of the app are still worked out from all of the code.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readCommit } from "../src/fetch/snapshot.ts";
import { openNotes } from "../src/notes/notes.ts";
import { Keys } from "../src/outbound/keys.ts";
import { CHECKER, OpenAI, READER } from "../src/outbound/openai.ts";
import { Budget } from "../src/outbound/pace.ts";
import { readCode } from "../src/read/read-code.ts";
import { startReading } from "../src/read/start-reading.ts";
import { makeResult } from "../src/report/result.ts";
import { RunLimits } from "../src/run-limits.ts";
import type { KnownFact, Result } from "../src/types.ts";
import { localArchive } from "./local-archive.ts";

const [clone, wanted, folder, earlier] = process.argv.slice(2);
if (!clone || !wanted || !folder) throw new Error("Needed: <clone> <commit> <folder for the result>");
const { OPENAI_API_KEY: openai } = process.env;
if (!openai) throw new Error("Needed: OPENAI_API_KEY");

const git = (...parts: string[]) =>
  execFileSync("git", ["-C", clone, ...parts])
    .toString()
    .trim();
const treeOf = (commit: string) => git("rev-parse", "--verify", `${commit}^{tree}`);
mkdirSync(folder, { recursive: true });

const startedAt = Date.now();
const commit = git("rev-parse", "--verify", `${wanted}^{commit}`);
const before = earlier ? readEarlier(earlier) : null;
const budget = new Budget(Number(process.env.CAP_USD ?? 5));
const limits = new RunLimits(300);
const keys = new Keys({ openai }, () => Promise.reject(new Error("Own keys are never renewed")));
const access = {
  keys,
  budget,
  limits,
  log: (line: object) =>
    note("calls.ndjson", { ...line, after: Math.round((Date.now() - startedAt) / 1000) }),
};
function note(file: string, line: object): void {
  appendFileSync(join(folder, file), `${JSON.stringify(line)}\n`);
}

const reader = new OpenAI(READER, access);
const checker = new OpenAI(CHECKER, access);
// What the models answered, for finding out where something got lost.
for (const model of [reader, checker]) {
  const ask = model.ask.bind(model) as (question: { name?: string }) => Promise<unknown>;
  const kept = async (question: { name?: string }) => {
    const answer = await ask(question);
    note("answers.ndjson", { name: question.name, answer });
    return answer;
  };
  model.ask = kept as typeof model.ask;
}

// OTHERS=acme/core=<clone>@<commit>,…: other repositories to look things up in.
const others = await Promise.all(
  (process.env.OTHERS?.split(",") ?? []).map(async (other) => {
    const [name, place] = other.split("=");
    const at = place.lastIndexOf("@");
    return { name, snapshot: await readCommit(localArchive(place.slice(0, at)), place.slice(at + 1)) };
  }),
);

const { reading, resumed } = await startReading({
  limits,
  reader,
  checker,
  saved: null,
  snapshot: { ...(await readCommit(localArchive(clone), commit)), others },
  known: before?.facts ?? [],
  gone: [],
  notes: before ? openNotes(before.result.sealed, treeOf(before.result.commit)) : null,
  oldCode: before ? await readCommit(localArchive(clone), before.result.commit) : null,
  onProgress: (stage, done, total) => console.log(stage, done, total, `$${budget.spent.toFixed(3)}`),
});
const only = process.env.ONLY?.split(",") ?? [];
for (const [id, { files }] of reading.units) {
  const isWanted = only.length === 0 || files.some((file) => only.some((start) => file.startsWith(start)));
  if (!isWanted) reading.units.delete(id);
}
const removed = reading.told.delete.bind(reading.told);
reading.told.delete = (id) => {
  const told = reading.told.get(id);
  // The two functions behind it say why.
  const by = new Error().stack
    ?.split("\n")
    .slice(2, 4)
    .join(" ")
    .match(/at (?:async )?(\S+) /g);
  const tasks = told?.tasks.map((task) => reading.tasks.get(task));
  if (told) note("dropped.ndjson", { by, tasks, statement: told.fact.statement, steps: told.fact.steps });
  return removed(id);
};
await readCode(reading, budget);
const tellers = [...reading.told.values()].filter(({ held }) => held.length === 0);
for (const { id, fact, held } of reading.told.values())
  if (held.length > 0) note("held.ndjson", { id, held, fact });
for (const task of reading.tasks.values())
  note("tasks.ndjson", { ...task, isTold: tellers.some(({ tasks }) => tasks.includes(task.id)) });
const result = await makeResult(reading, {
  kind: before ? "update" : "first",
  resumed,
  treeId: treeOf(commit),
  startedAt,
  usd: budget.spent,
  models: [READER.id, CHECKER.id],
  secretsFoundLate: reader.secretsHidden,
});
writeFileSync(join(folder, "result.json"), JSON.stringify(result, null, 1));
writeFileSync(join(folder, "facts.json"), JSON.stringify(factsAfter(before?.facts ?? [], result), null, 1));
writeFileSync(join(folder, "app-rules.json"), JSON.stringify(reading.plan.appRules, null, 1));
const { changes, same, absent, held, receipt } = result;
console.log({
  changes: changes.length,
  same: same.length,
  absent: absent.length,
  held: held.length,
  ...receipt,
});

function readEarlier(from: string): { result: Result; facts: KnownFact[] } {
  const read = (name: string) => JSON.parse(readFileSync(join(from, name), "utf8"));
  return { result: read("result.json"), facts: read("facts.json") };
}

/** What Clevera would have after this result. */
function factsAfter(known: KnownFact[], { changes, absent }: Result): KnownFact[] {
  const facts = new Map(known.map((fact) => [fact.id, fact]));
  for (const { id, fact } of changes) facts.set(id, { id, ...fact });
  for (const { id } of absent) facts.delete(id);
  return [...facts.values()];
}
