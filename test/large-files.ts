/** A very large file is held in parts, and an edit moves the places where it is cut. Nothing may get lost at a cut. */
import { checkText } from "../src/protect/safety-check.ts";
import { changeBehind, claimsTogether } from "../src/read/change-behind.ts";
import { settleDoubts } from "../src/read/look-again.ts";
import { doubt, tell } from "../src/read/reading.ts";
import type { NotedUnit } from "../src/types.ts";
import { OldCode } from "../src/update/what-changed.ts";
import { expect } from "./expect.ts";
import { factSaying, makeReading } from "./make-reading.ts";
import { snapshotOf } from "./make-snapshot.ts";

const FILE = "src/help.ts";
const PART_2 = `${FILE} (part 2)`;
/** About 40,000 tokens, so two parts. */
const LINES = Array.from(
  { length: 3000 },
  (_, index) => `say("Help number ${index} for the people of a team");\n`,
);
const ADDED = Array.from(
  { length: 100 },
  (_, index) => `say("Fresh advice ${index} for the people of a team");\n`,
);
const COMMENT = "The quota is really nine hundred for customers who came before the summer";

export async function checkLargeFiles(): Promise<void> {
  const before = await snapshotOf({ [FILE]: LINES.join("") });
  const after = await snapshotOf({ [FILE]: [...ADDED, ...LINES].join("") });
  const crossed = before.files.get(FILE)!.text.trimEnd().split("\n").at(-1)!;
  expect(
    "text goes to the next part when lines are added",
    after.files.get(PART_2)!.text.includes(crossed),
    true,
  );

  const grown = new OldCode(before, after, new Map());
  const changed = [...grown.diffs].map(([path, diff]) => [path, diff.match(/^[+-](?![+-]{2} )/gm)?.length]);
  expect("only the added lines are a change", changed, [[FILE, ADDED.length]]);
  expect("its facts are known to be in both parts now", grown.whereIs(FILE), [FILE, PART_2]);
  expect(
    "a part that got no new lines has nothing to read",
    grown.changesIn([PART_2], [PART_2], new Set([FILE, PART_2])),
    [],
  );

  const short = await snapshotOf({ [FILE]: LINES.slice(1500).join("") });
  const shrunk = new OldCode(before, short, new Map());
  expect("what is left of a part is found when the file isn't cut any more", shrunk.whereIs(PART_2), [FILE]);
  expect("and the rest is known to be gone", [...shrunk.diffs.keys()], [FILE]);

  await checkDoubt(crossed);
  await checkCutComment();
  await checkLongChange();
}

/** The part that has the text now is in another unit, and nothing else leads there. */
async function checkDoubt(crossed: string): Promise<void> {
  const files = { "src/page.ts": "open();", [FILE]: [...ADDED, ...LINES].join("") };
  const statement = "Nobody waits longer.";
  const reading = await makeReading(
    files,
    (_name, _ask, code) => {
      const verdict = code.includes(crossed) ? "same" : "absent";
      return { known: [{ ref: "f1", verdict, why: "", changed_line: "", now: [] }], facts: [] };
    },
    { known: { known: { ...factSaying(statement), area: "", screen: "" } } },
  );
  const other: NotedUnit = {
    id: "other",
    name: FILE,
    files: [FILE, PART_2],
    hashes: {},
    wording: "",
    state: "read",
  };
  reading.units.set(other.id, other);
  reading.homes.set("known", { unit: "unit", files: ["src/page.ts", PART_2] });
  doubt(reading, "known", "unit", "");
  await settleDoubts(reading);
  expect(
    "a fact is looked for in all its files before it is called absent",
    reading.told.get("known")?.change,
    "same",
  );
  expect("and goes on being tied to them", reading.told.get("known")?.files, ["src/page.ts", PART_2]);
}

/** The second part begins inside a comment. Seen alone, its comments would pass for code, and the reverse. */
async function checkCutComment(): Promise<void> {
  const inside = Array.from(
    { length: 3000 },
    (_, index) => `  about the number ${index} and what we think of it\n`,
  );
  const code = `"""\n${inside.join("")}"""\nlimit = 5\n"""${COMMENT}."""\n`;
  const snapshot = await snapshotOf({ "app/limits.py": code });
  expect("this file is cut inside a comment", snapshot.files.has("app/limits.py (part 2)"), true);
  expect("a comment behind the cut stays inside", await checkText(`${COMMENT}.`, snapshot), [
    "copied comment",
  ]);
}

/** A question has room for a part of a very long change. It has to be the part that the fact was found by. */
async function checkLongChange(): Promise<void> {
  const reading = await makeReading({ [FILE]: LINES.slice(0, 1).join("") }, () => ({}));
  reading.diffs.set(FILE, [...LINES, ...LINES].map((line, index) => `+${index} ${line}`).join(""));
  const at = [5, 2000, 4000, 5900];
  for (const line of at) {
    const changedLine = `${line} ${LINES[line % LINES.length]!.trim()}`;
    const fact = factSaying(`Number ${line}.`);
    tell(reading, { id: `${line}`, fact, change: "new", why: "", unit: "unit", files: [FILE], changedLine });
  }
  const claims = [...reading.told.values()].map((told) => ({ told }));
  const groups = claimsTogether(reading, claims, 20);
  const isShown = groups.flatMap((group) => {
    const facts = group.map(({ told }) => told);
    const change = changeBehind(reading, [FILE], facts);
    return facts.map(({ changedLine }) => change.includes(changedLine!));
  });
  expect("whoever proves a fact sees the line it was found by", isShown, [true, true, true, true]);
  expect("facts from parts that fit are proven together", groups.length < claims.length, true);
}
