/** What may happen to a known fact in an update, with a reader whose answers are written here. */
import { joinNews } from "../src/read/join-news.ts";
import { matchNewFacts } from "../src/read/match-new.ts";
import { proveNewTexts } from "../src/read/prove.ts";
import { keepKnownText, type Reading, tell } from "../src/read/reading.ts";
import { weighChanges } from "../src/read/weigh-changes.ts";
import { expect } from "./expect.ts";
import { whatListsAreFor } from "../src/update/list-files.ts";
import { namesNear } from "../src/update/used-near.ts";
import { factSaying, makeReading } from "./make-reading.ts";
import { snapshotOf } from "./make-snapshot.ts";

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

  await checkCorrections();
  await checkWhatChangesAreFor();

  const checked = await readingWith({});
  checked.unchecked.add("known");
  tell(checked, {
    id: "known",
    fact: BOTH,
    change: "meaning",
    why: "",
    unit: "unit",
    files: [FILE],
    checked: true,
  });
  keepKnownText(checked, checked.told.get("known")!);
  expect(
    "a fact that was checked stays checked when its old text comes back",
    checked.told.get("known")!.checked,
    true,
  );
}

const LINE = 'if (name.length > 40) return "Too long";';
const POLICY = factSaying("A refund is made only if the policy allows it, and the payment went through.");
const SHORTER = factSaying("A refund is made for every seat if the payment went through.");
const WHOLE = factSaying(
  "A refund is made for every seat, only if the policy allows it and the payment went through.",
);

/** The reader forgets the plan, and says of the colour what is true of the price. */
async function entriesAfterCorrection() {
  const price = { name: "Blank price", value: "Clears it." };
  const known = {
    ...SHORTER,
    statement: "A refund is made for one seat if the payment went through.",
    plans: ["Business"],
    values: [price, { name: "Blank colour", value: "Resets to 1." }],
  };
  const fact = { ...SHORTER, values: [price, { name: "Blank colour", value: "Clears it." }] };
  const gone = [{ what: "for one seat", line: CHANGED_LINE }];
  const lines = {
    decided_by: LINE,
    met_at: LINE,
    finished_by: { controls: [], line: "" },
    way: [CHANGED_LINE],
  };
  const proof = {
    ref: "f1",
    ...lines,
    needs: [],
    there_for: [],
    gone,
    result: "right",
    look_up: [],
    fact: [],
  };
  const reading = await makeReading({ [FILE]: LINE }, () => ({ proofs: [proof] }), {
    known: { known },
    diffs: { [FILE]: CHANGED_LINE },
  });
  tell(reading, { id: "known", fact, change: "meaning", why: "", unit: "unit", files: [FILE] });
  await proveNewTexts(reading);
  const { statement, plans, values } = reading.told.get("known")!.fact;
  return { statement, plans, values };
}

/** An approved fact keeps what no changed line made false; and news that a corrected fact tells don't come twice. */
async function checkCorrections(): Promise<void> {
  const correctedWith = async (answers: object[]) => {
    const proof = { ref: "f1", decided_by: LINE, met_at: LINE, finished_by: { controls: [], line: "" } };
    const empty = {
      needs: [],
      there_for: [],
      way: [CHANGED_LINE],
      gone: [],
      result: "right",
      look_up: [],
      fact: [],
    };
    const reading = await makeReading(
      { [FILE]: LINE },
      () => ({ proofs: [{ ...proof, ...empty, ...answers.shift() }] }),
      { known: { known: POLICY }, diffs: { [FILE]: CHANGED_LINE } },
    );
    tell(reading, { id: "known", fact: SHORTER, change: "meaning", why: "", unit: "unit", files: [FILE] });
    await proveNewTexts(reading);
    return reading.told.get("known")!.fact.statement;
  };
  expect("a condition doesn't get lost in a correction", await correctedWith([{}, {}, {}]), POLICY.statement);
  expect(
    "it comes back in the corrected text",
    await correctedWith([{}, { result: "fix", fact: [{ ...WHOLE, files: [FILE] }] }]),
    WHOLE.statement,
  );
  const gone = [{ what: "only if the policy allows it", line: CHANGED_LINE }];
  expect("or goes with the line that ended it", await correctedWith([{ gone }]), SHORTER.statement);

  const entries = await entriesAfterCorrection();
  expect("a plan and a value that went missing come back, and the correction stays", entries, {
    statement: SHORTER.statement,
    plans: ["Business"],
    values: [
      { name: "Blank price", value: "Clears it." },
      { name: "Blank colour", value: "Resets to 1." },
    ],
  });
  const way = ["type Refund = string;"];
  expect(
    "a correction without a way from the change is not made",
    await correctedWith([{ way }, { way }, { way }]),
    POLICY.statement,
  );

  const twice = await readingWith({ join: { covered: [{ ref: "f1", by: "k1" }], join: [] } });
  tell(twice, { id: "known", fact: BOTH, change: "meaning", why: "", unit: "unit", files: [FILE] });
  await joinNews(twice);
  expect("news that a corrected fact tells already are dropped", saidIn(twice), [
    ["known", "meaning", BOTH.statement],
  ]);
  keepKnownText(twice, twice.told.get("known")!);
  expect("and come back when the correction doesn't hold", saidIn(twice), [
    ["fresh", "new", NEWS.statement],
    ["known", "same", KNOWN.statement],
  ]);
}

/** A changed list, or a refusal, says little without what uses it. */
async function checkWhatChangesAreFor(): Promise<void> {
  const apps = Object.fromEntries(
    ["one", "two", "three", "four"].map((name) => [`apps/${name}/app.json`, `{ "name": "${name}" }`]),
  );
  const snapshot = await snapshotOf({
    ...apps,
    "langs.json": '{ "languages": ["en", "id"] }',
    "src/settings.ts": 'const LANGS = load("langs.json").languages;',
    "src/sign-in.ts": "if (findByPassword(user)) letIn(user);",
    "src/check.ts": "if (needsKey) return refuse(findByPassword(user));",
  });
  expect(
    "a changed settings file comes with the line that uses it",
    whatListsAreFor(["langs.json"], snapshot).includes("const LANGS"),
    true,
  );
  expect(
    "a new entry comes with the others of its kind",
    whatListsAreFor(["apps/one/app.json"], snapshot).includes("one of 4 files of this kind"),
    true,
  );
  expect("code is no list", whatListsAreFor(["src/check.ts"], snapshot), "");
  const change = "@@ -1 +1 @@\n+if (needsKey) return refuse(findByPassword(user));";
  expect(
    "a refusal comes with the other places that handle the same case",
    namesNear([change], snapshot, (path) => path === "src/check.ts"),
    ["findByPassword"],
  );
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
