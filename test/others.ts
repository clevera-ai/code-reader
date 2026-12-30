/** Another repository of the product is searched, never written about; and what a fact found there is watched. */
import { readOthers, repositoryNamed } from "../src/fetch/other-repositories.ts";
import { checkText } from "../src/protect/safety-check.ts";
import type { Proof } from "../src/read/answers.ts";
import { lookInNewOthers } from "../src/read/first-look.ts";
import { aboutOthers, findChangesElsewhere, namesShared, restsOn } from "../src/read/other-code.ts";
import { placesNaming } from "../src/select/find-lines.ts";
import { readSettings } from "../src/settings.ts";
import type { OtherRepository } from "../src/types.ts";
import { expect } from "./expect.ts";
import { factSaying, makeReading } from "./make-reading.ts";
import { snapshotOf } from "./make-snapshot.ts";

const RULE = "src/loyal-guests.php";
const COUNT = "$data['nights_stayed'] = count_nights( $bookings, 'checked_out' );";

const NOTHING: Omit<Proof, "ref"> = {
  result: "right",
  fact: [],
  decided_by: "",
  met_at: "",
  needs: [],
  there_for: [],
  way: [],
  gone: [],
  look_up: [],
  finished_by: { controls: [], line: "" },
};

const core = async (line: string): Promise<OtherRepository> => ({
  name: "acme/hotel",
  snapshot: await snapshotOf({
    "src/guest-data.php": `<?php\nfunction collect( $bookings ) {\n  $data = [];\n  ${line}\n  return $data;\n}`,
    "src/rooms.php": "<?php\n$room_size = 4;",
  }),
});

export async function checkOthers(): Promise<void> {
  const known = { stays: factSaying("Counts nights."), other: factSaying("Another fact.") };
  const reading = await makeReading(
    { [RULE]: "<?php\nclass Rule {\n  function name() { return 'nights-stayed'; }\n}", "src/b.php": "<?php" },
    () => ({}),
    { known },
  );
  const { snapshot } = reading;
  expect("without another repository nothing is said about one", aboutOthers([RULE], snapshot), "");
  snapshot.others = [await core(COUNT)];

  expect("a name counts however each side writes it", namesShared([RULE], snapshot), ["nights_stayed"]);
  expect(
    "its lines are shown with the repository they are from",
    placesNaming("nights_stayed", snapshot, () => true).map(({ path }) => path),
    ["src/guest-data.php (in the repository acme/hotel)"],
  );
  expect(
    "names from the code of the other repository don't leave the run either",
    (await checkText("The value is in guest_data_nights or nights_stayed.", snapshot)).length > 0,
    true,
  );

  const proof = { decided_by: COUNT, met_at: "", needs: [] } as unknown as Proof;
  expect(
    "a fact remembers only names that its own code has too",
    restsOn(proof, [RULE], ["nights_stayed", "count_nights", "room_size"], snapshot),
    ["nights_stayed"],
  );

  reading.homes.set("stays", { unit: "unit", files: [RULE], elsewhere: ["nights_stayed"] });
  findChangesElsewhere(reading, [await core(COUNT)]);
  expect("the same lines there ask nothing", reading.lookAgain.size, 0);
  findChangesElsewhere(reading, [await core(COUNT.replace("checked_out", "booked"))]);
  expect(
    "lines that changed there ask about the facts that rest on them",
    [...reading.lookAgain.keys()],
    ["stays"],
  );
  const [change = ""] = reading.lookAgain.get("stays") ?? [];
  expect("with what changed", [change.includes("'booked'"), change.includes("'checked_out'")], [true, true]);

  await checkFirstLook();

  const { lookUpIn } = readSettings({ CLEVERA_LOOK_UP_IN: "acme/hotel, acme/api@develop" });
  expect("the workflow file may name several", lookUpIn, ["acme/hotel", "acme/api@develop"]);
  expect("with a branch", repositoryNamed("acme/api@release/2.x"), {
    owner: "acme",
    repository: "api",
    branch: "release/2.x",
  });
  const odd = ["acme", "acme/..", "https://example.com/a/b", "acme/a/b", "acme/api?x=1"];
  expect("nothing else is taken for a name", odd.map(repositoryNamed).filter(Boolean), []);
  const { others, missing } = await readOthers(["acme/.."], "");
  expect("one that can't be had doesn't end the run", [others.length, missing], [0, ["acme/.."]]);
}

/** Facts from before the other repository was connected. */
async function checkFirstLook(): Promise<void> {
  const known = { stays: factSaying("Counts the nights a guest stayed.") };
  const correction = factSaying("Counts the nights of stays that ended in a check-out.");
  const asked: string[] = [];
  const lookIn = async (...proofs: Partial<Proof>[]) => {
    const reading = await makeReading(
      { [RULE]: "<?php\nfunction name() { return 'nights-stayed'; }" },
      (_, ask) => {
        asked.push(ask);
        const [ref = ""] = /\bf\d+\b/.exec(ask) ?? [];
        return { proofs: [{ ...NOTHING, ref, ...proofs.shift() }] };
      },
      { known: { stays: known.stays } },
    );
    reading.snapshot.others = [await core(COUNT)];
    await lookInNewOthers(reading);
    return reading;
  };
  const lookUp: Partial<Proof> = { result: "look_up", look_up: ["nights_stayed"] };
  const line = { decided_by: COUNT, met_at: COUNT };

  const right = await lookIn(lookUp, { ...line, result: "right" });
  const { change, elsewhere } = right.told.get("stays")!;
  expect(
    "an approved fact that holds there stays, and rests on it",
    [change, elsewhere],
    ["same", ["nights_stayed"]],
  );
  expect("its lines are brought when asked for", asked[1].includes(COUNT), true);
  expect("it is done once", right.otherCommits["acme/hotel"], right.snapshot.others![0].snapshot.commit);
  const calls = asked.length;
  await lookInNewOthers(right);
  expect("and not again", asked.length, calls);

  const gone = [{ what: "Counts the nights a guest stayed", line: COUNT }];
  const fixed = await lookIn(lookUp, {
    ...line,
    result: "fix",
    fact: [{ ...correction, files: [RULE] }],
    gone,
  });
  const told = fixed.told.get("stays")!;
  expect(
    "one that lacks something is corrected",
    [told.change, told.fact.statement],
    ["meaning", correction.statement],
  );
  const ownLine = { decided_by: "return 'nights-stayed';", met_at: "return 'nights-stayed';" };
  const reworded = await lookIn({ ...ownLine, result: "fix", fact: [{ ...correction, files: [RULE] }] });
  expect("without a line from there, the approved words stay", reworded.told.get("stays")!.fact, known.stays);
  const dropped = await lookIn({ result: "drop" });
  expect("and none is lost", dropped.told.get("stays")!.change, "same");
}
