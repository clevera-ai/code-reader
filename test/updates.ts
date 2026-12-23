/** What may happen to a known fact in an update, with a reader whose answers are written here. */
import { matchNewFacts } from "../src/read/match-new.ts";
import { type Reading, tell } from "../src/read/reading.ts";
import { weighChanges } from "../src/read/weigh-changes.ts";
import { expect } from "./expect.ts";
import { factSaying, makeReading } from "./make-reading.ts";

const FILE = "src/pages/team.ts";
const CHANGED_LINE = '+  if (name.length > 40) return "Too long";';
const KNOWN = factSaying("The form of a team needs a name and a colour.");
const NEWS = factSaying("The form of a team takes a name of at most 40 letters.");
const BOTH = factSaying("The form of a team needs a name of at most 40 letters and a colour.");

export async function checkUpdates(): Promise<void> {
  const whole = await readingWith({
    match: { matches: [{ ref: "n1", same_as: "n1.1", verdict: "adds", why: "" }] },
    compare: verdict({ verdict: "meaning", changed_line: CHANGED_LINE, now: [{ ...BOTH, files: [FILE] }] }),
    join: { covered: [{ ref: "f1", by: "k1" }], join: [] },
  });
  await matchNewFacts(whole);
  expect("news that belongs to a known fact completes it", saidIn(whole), [
    ["known", "meaning", BOTH.statement],
  ]);

  const apart = await readingWith({
    match: { matches: [{ ref: "n1", same_as: "n1.1", verdict: "adds", why: "" }] },
    compare: verdict({ verdict: "same", changed_line: "", now: [] }),
  });
  await matchNewFacts(apart);
  expect("news that a known fact doesn't take in stays a fact of its own", saidIn(apart), [
    ["fresh", "new", NEWS.statement],
    ["known", "same", KNOWN.statement],
  ]);

  const weighed = await readingWith({ weigh: { keep_old: ["c1"] } });
  tell(weighed, { id: "known", fact: BOTH, change: "meaning", why: "", unit: "unit", files: [FILE] });
  await weighChanges(weighed, new Set());
  expect("a change that isn't worth an approval leaves the known fact as it was", saidIn(weighed), [
    ["fresh", "new", NEWS.statement],
    ["known", "same", KNOWN.statement],
  ]);
}

function verdict(answer: object) {
  return { known: [{ ref: "f1", why: "", ...answer }], facts: [] };
}

function saidIn({ told }: Reading): string[][] {
  return [...told.values()].map(({ id, change, fact }) => [id, change, fact.statement]).sort();
}

async function readingWith(answers: Record<string, unknown>): Promise<Reading> {
  const reading = await makeReading({ [FILE]: "export const team = 1;" }, (name) => answers[name], {
    known: { known: KNOWN },
    diffs: { [FILE]: CHANGED_LINE },
  });
  tell(reading, { id: "fresh", fact: NEWS, change: "new", why: "", unit: "unit", files: [FILE] });
  return reading;
}
