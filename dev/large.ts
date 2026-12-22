/**
 * A made-up repository with hundreds of thousands of files, to see that time and memory grow in step with its size:
 * `node dev/large.ts 100000`, then with twice as many.
 */
import { Readable } from "node:stream";
import { readCommit } from "../src/fetch/snapshot.ts";
import { checkFacts } from "../src/protect/safety-check.ts";
import { mostUsefulFirst } from "../src/select/order.ts";
import { mapOf } from "../src/select/map.ts";
import { makeUnits } from "../src/select/units.ts";
import { notesOf } from "../test/units.ts";
import { tarOf } from "../test/make-snapshot.ts";
import type { Fact, ReadingPlan } from "../src/types.ts";

const FILES_IN_A_FOLDER = 20;
const EVERYTHING: ReadingPlan = { product: "", shared: [], skip: [], rules: { rules: [], hashes: {} } };
const count = Number(process.argv[2] ?? 100_000);

/** Screens, each with parts it uses, in 50 apps with texts of their own. */
function* repository(renamed: boolean): Generator<[string, string]> {
  for (let app = 0; app < 50; app++) {
    yield [`apps/app${app}/package.json`, `{"name": "@shop/app${app}"}`];
    const texts = Array.from({ length: 2000 }, (_, index) => `"title${index}": "The title of page ${index}"`);
    yield [`apps/app${app}/locales/en.json`, `{${texts.join(",")}}`];
  }
  for (let index = 0; index < count; index++) {
    const folder = Math.floor(index / FILES_IN_A_FOLDER);
    const app = folder % 50;
    const isScreen = index % FILES_IN_A_FOLDER === 0;
    const root = `apps/app${app}/${renamed ? "web" : "src"}`;
    const next = isScreen ? "" : `import { Part } from "./Part${index - 1}";`;
    const name = isScreen ? `pages/area${folder}/Page` : `pages/area${folder}/Part${index}`;
    yield [
      `${root}/${name}.tsx`,
      `${next}\nexport const Part = () => <h1>{t("title${index % 2000}")} number ${index}</h1>;\n`,
    ];
  }
}

function* inOneArchive(renamed: boolean): Generator<Buffer> {
  for (const [path, text] of repository(renamed)) {
    // Without the two empty blocks at the end, which belong to the whole archive.
    const blocks = [...tarOf({ [path]: text })];
    yield* blocks.slice(0, -1);
  }
  yield Buffer.alloc(1024);
}

const archive = (renamed: boolean) => ({
  open: async () => Readable.from(inOneArchive(renamed)),
  hasTopFolder: false,
});

let last = performance.now();
function step(name: string): void {
  const now = performance.now();
  const memory = Math.round(process.resourceUsage().maxRSS / 1024);
  console.log(`${name.padEnd(28)} ${((now - last) / 1000).toFixed(1)} s, most memory ${memory} MB`);
  last = now;
}

const snapshot = await readCommit(archive(false), "0");
step(`read ${snapshot.files.size} files`);
mapOf(snapshot);
step("map");
const units = makeUnits(snapshot, EVERYTHING, null);
step(`${units.length} units`);
mostUsefulFirst(units, snapshot);
step("order");
const fact: Fact = {
  kind: "action",
  area: "Pages",
  screen: "Page",
  route: "",
  statement: "",
  steps: [],
  labels: ["The title of page 7"],
  values: [],
  roles: [],
  plans: [],
  available: true,
  gate: "none",
};
const facts = Array.from({ length: 10_000 }, (_, index) => ({
  id: String(index),
  fact: { ...fact, statement: `People can change the title of page ${index} at any time they like.` },
  why: "",
}));
const { safe } = await checkFacts(facts, snapshot);
step(`${safe.size} of 10000 facts safe`);

const notes = notesOf(snapshot, units);
const renamed = await readCommit(archive(true), "1");
step("read again, all renamed");
const next = makeUnits(renamed, EVERYTHING, notes);
const known = new Set(units.map((unit) => unit.id));
step(`${next.filter((unit) => known.has(unit.id)).length} of ${next.length} units kept`);
