/** A reading of a few files with a reader whose answers are written in the check. The first file is the only unit. */
import type { OpenAI } from "../src/outbound/openai.ts";
import { NO_RULES } from "../src/read/plan.ts";
import type { Reading } from "../src/read/reading.ts";
import type { Fact, NotedUnit } from "../src/types.ts";
import { snapshotOf } from "./make-snapshot.ts";

interface Before {
  known?: Record<string, Fact>;
  diffs?: Record<string, string>;
  hasOldCode?: boolean;
}

export async function makeReading(
  files: Record<string, string>,
  answer: (name: string, ask: string, code: string) => unknown,
  { known = {}, diffs = {}, hasOldCode = true }: Before = {},
): Promise<Reading> {
  const [file] = Object.keys(files);
  const unit: NotedUnit = { id: "unit", name: file, files: [file], hashes: {}, wording: "", state: "read" };
  const reader = {
    ask: ({ name, ask, code }: { name: string; ask: string; code?: unknown }) =>
      Promise.resolve(answer(name, ask, String(code ?? ""))),
  };
  const reading: Partial<Reading> = {
    snapshot: await snapshotOf(files),
    reader: reader as unknown as OpenAI,
    plan: { product: "", shared: [], skip: [], appRules: NO_RULES },
    tokensAtOnce: 100_000,
    units: new Map([[unit.id, unit]]),
    known: new Map(Object.entries(known).map(([id, fact]) => [id, { id, ...fact }])),
    homes: new Map(Object.keys(known).map((id) => [id, { unit: "unit", files: [file] }])),
    gone: new Map(),
    told: new Map(),
    tasks: new Map(),
    doubts: new Map(),
    lookAgain: new Map(),
    guesses: new Map(),
    unitChanges: new Map(),
    shownChanges: new Map(),
    unchecked: new Set(),
    diffs: new Map(Object.entries(diffs)),
    hasOldCode,
    otherCommits: {},
  };
  return reading as Reading;
}

export function factSaying(statement: string): Fact {
  return {
    kind: "limit",
    area: "Team",
    screen: "Team",
    route: "",
    statement,
    steps: [],
    labels: [],
    values: [],
    roles: [],
    plans: [],
    needs: [],
    available: true,
    gate: "none",
  };
}
