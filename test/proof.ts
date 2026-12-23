/** A new fact leaves only with lines from the code that prove it; the reader's answers are written here. */
import { proveNewTexts } from "../src/read/prove.ts";
import { ShownText } from "../src/read/quotes.ts";
import { type Reading, tell, type ToldFact } from "../src/read/reading.ts";
import { withRelated } from "../src/update/whole-change.ts";
import type { Fact } from "../src/types.ts";
import { expect } from "./expect.ts";
import { factSaying, makeReading } from "./make-reading.ts";

const PAGE = "src/pages/seats.ts";
const LINE = 'show("Seats"); if (used >= mostSeats()) refuse();';
const FILES = { [PAGE]: LINE, "src/plans/limits.ts": "export function mostSeats() {\n  return 5;\n}" };
const LIMIT = factSaying("A team has up to 5 seats.");
const LONGER = factSaying("On Pro, a team has up to 5 seats.");

export async function checkProof(): Promise<void> {
  const menu = new ShownText([
    `<div v-if="mayEdit">\n  <hr>\n  <Item @click="remove">Delete it</Item>\n</div>`,
  ]);
  expect(
    "a button copied with the condition around it is there",
    menu.has('<Item v-if="mayEdit" @click="remove">Delete it</Item>'),
    true,
  );
  expect(
    "with another condition it isn't",
    menu.has('<Item v-if="isOwner" @click="remove">Delete it'),
    false,
  );

  const shown = new ShownText(["if (used >= 5)\n  refuse();", 'name("a \\"b\\"")']);
  expect("a line is found whatever its spaces", shown.has("if (used >=5) refuse();"), true);
  expect("lines may be left out in between", shown.has('if (used >= 5)\nname("a "b"")'), true);
  expect("a line that isn't there is not", shown.has("if (used >= 6)"), false);
  expect("no line proves nothing", shown.has(" "), false);

  expect("a fact with its lines stays", await saidAfter([{}]), [[LIMIT.statement, true]]);
  expect("a made-up line is asked for again", await saidAfter([{ decided_by: "seats = 5" }, {}]), [
    [LIMIT.statement, true],
  ]);
  const invented = { decided_by: "seats = 5" };
  expect("without a line the fact goes", await saidAfter([invented, invented, invented]), []);

  const needs = [
    { kind: "plan", what: "Pro", line: LINE },
    { kind: "need", what: "Seats are switched on", line: "seatsAreOn()" },
  ];
  const taken = await readingAfter([{ needs }]);
  const [{ fact }] = taken.told.values();
  expect("who may and what it needs come from lines that are there", [fact.plans, fact.needs], [["Pro"], []]);

  const asked: string[] = [];
  const lookUp = { result: "look_up", decided_by: "", met_at: "", look_up: ["mostSeats"] };
  const found = await saidAfter([lookUp, { decided_by: "return 5;" }], asked);
  expect(
    "what is defined elsewhere is brought",
    asked.map((ask) => ask.includes("return 5;")),
    [false, true],
  );
  expect("and proves the fact", found, [[LIMIT.statement, true]]);

  const inWords: string[] = [];
  await saidAfter([{ ...lookUp, look_up: ["What Limits.mostSeats() returns"] }, {}], inWords);
  expect("a name inside a question is looked up too", inWords[1].includes("return 5;"), true);

  const changed = (change: ToldFact["change"]) => ({ change, known: { fact: LIMIT } });
  expect("a known fact is never asked for proof", await saidAfter([], [], changed("same")), [
    [LONGER.statement, true],
  ]);
  expect(
    "a change nobody can show leaves the known fact",
    await saidAfter([{ result: "drop" }], [], changed("meaning")),
    [[LIMIT.statement, true]],
  );

  const diffs = new Map([
    ["ui/settings_menu.tsx", "-name"],
    ["pages/home.tsx", `+<SettingsMenu name="Feed" />${" ".repeat(30_000)}`.slice(0, 29_990)],
    ["pages/other.tsx", "+other"],
  ]);
  expect(
    "of a large change, the files that use the changed one go along",
    withRelated(["ui/settings_menu.tsx"], ["-name"], diffs).map((diff) => diff.slice(0, 6).trim()),
    ["-name", "+<Sett"],
  );
}

interface Told {
  change?: ToldFact["change"];
  known?: Record<string, Fact>;
}

async function saidAfter(answers: object[], asked?: string[], told?: Told): Promise<[string, boolean][]> {
  const reading = await readingAfter(answers, asked, told);
  return [...reading.told.values()].map(({ fact, proven }) => [fact.statement, proven]);
}

/** What is told in the end, when the reader answers like this, round after round. */
async function readingAfter(
  answers: object[],
  asked: string[] = [],
  { change = "new", known = {} }: Told = {},
): Promise<Reading> {
  const reading: Reading = await makeReading(
    FILES,
    (_, ask) => {
      asked.push(ask);
      const proof = {
        ref: "f1",
        decided_by: LINE,
        met_at: LINE,
        finished_by: { controls: [], line: "" },
        needs: [],
        way: [],
        gone: [],
        result: "right",
        look_up: [],
        fact: [],
      };
      return { proofs: [{ ...proof, ...answers[asked.length - 1] }] };
    },
    { known },
  );
  const fact = change === "new" ? LIMIT : LONGER;
  tell(reading, { id: "fact", fact, change, why: "", unit: "unit", files: [PAGE] });
  await proveNewTexts(reading);
  return reading;
}
