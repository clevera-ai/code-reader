/**
 * Nothing that looks like code, a secret or an internal detail leaves in a fact, whichever field it is in; what a customer
 * can see on the screen may.
 */
import { checkFacts } from "../src/protect/safety-check.ts";
import type { Fact } from "../src/types.ts";
import { expect } from "./expect.ts";
import { snapshotOf } from "./make-snapshot.ts";

const PLAN = "Project Nightjar replaces this whole screen in March for Quellmark";
const KEY = `AKIA${"QYLPMN5HHHFPZAM2"}`;

const CODE = {
  "package.json": "{}",
  "src/pages/Team.tsx": `
    // ${PLAN}
    const OWNER = "petra.voss@quellmark.test";
    const BOARD = "https://grafana.nightjar.internal/d/abc";
    const QUERY = "select * from users where (id = $1) and role = 'x'";
    const plan = PLANS.find((entry) => entry.name === chosen);
    <Button title="Invite a teammate">Send invite</Button> <p>Write to help@shop.test</p> <p>Up to {count} people</p>
    toast("The invitation was sent"); <Route path="/team/:id/edit" />`,
  "app/views/team.html.erb": "<%# the quota is really nine hundred for old customers %><b>Members</b>",
  "lib/ledger.py":
    '"""Never tell anybody that seats are not counted at night."""\nMAX_SEATS = 5\nclass BillingLedgerSync: pass',
  "routes/web.php": "Route::get('customers/{customer}/archive', $x); $secretMargin = 5;",
  "src/Billing/SeatReconciler.vue": "<template><b>Seats</b></template>",
  "ios/TeamViewController.swift": "class TeamViewController { /* Ask Wilhelmina about the grace period */ }",
};

const FACT: Fact = {
  kind: "action",
  area: "Team",
  screen: "Team",
  route: "",
  statement: "People can be invited to the team.",
  steps: [],
  labels: [],
  values: [],
  roles: [],
  plans: [],
  available: true,
  gate: "none",
};

const HELD: Record<string, [Partial<Fact>, reason: string]> = {
  "file path as address": [{ route: "src/pages/Team.tsx" }, "not an address"],
  "key as address": [{ route: `/${KEY}` }, "unknown address"],
  "message hidden in an address": [{ route: "/the-owner-is-petra" }, "unknown address"],
  "code as address": [{ route: "PLANS.find((entry) => entry.name)" }, "not an address"],
  "path of a source file as address": [{ route: "/src/Billing/SeatReconciler" }, "file name"],
  "source folder as address": [{ route: "/src/Billing/" }, "file name"],
  "variable as address": [{ route: "/secretMargin" }, "unknown address"],
  "name only a file has": [{ statement: "The SeatReconciler shows the seats." }, "name in the code"],
  "email as role": [{ roles: ["petra.voss@quellmark.test"] }, "email address"],
  "key as plan": [{ plans: [KEY] }, "secret"],
  "email from the code": [
    { values: [{ name: "Contact", value: "petra.voss@quellmark.test" }] },
    "email address",
  ],
  "link from the code": [{ steps: ["Open https://grafana.nightjar.internal/d/abc"] }, "internal host"],
  "query from the code": [{ statement: "select * from users where (id = $1) and role = 'x'" }, "copied code"],
  code: [{ statement: "Uses PLANS.find((entry) => entry.name === chosen)" }, "copied code"],
  "comment in JavaScript": [{ statement: `${PLAN}.` }, "copied comment"],
  "comment in a template": [{ statement: "The quota is really nine hundred for you." }, "copied comment"],
  "comment in Python": [{ labels: ["Tell anybody that seats are not counted"] }, "copied comment"],
  "person in a comment": [{ statement: "Wilhelmina decides about it." }, "name in a comment"],
  file: [{ statement: "See TeamViewController.swift for this." }, "file name"],
  constant: [{ statement: "MAX_SEATS is 5." }, "name in the code"],
  class: [{ statement: "The BillingLedgerSync runs at night." }, "name in the code"],
  "hex key": [{ statement: `Use ${"9f86d081".repeat(5)} to sign in.` }, "secret"],
  "invisible signs": [{ statement: "People can\u200b be invited." }, "invisible signs"],
};

const FINE: Record<string, Partial<Fact>> = {
  "plain sentence": {},
  "words on the screen": {
    statement: 'Select "Invite a teammate", then "Send invite".',
    labels: ["Send invite"],
  },
  "address on the screen": { statement: "Write to help@shop.test." },
  "example address": { statement: "Enter an address such as jane@example.com." },
  "address of a page": { route: "/team/{id}/edit" },
  "address without a slash in the code": { route: "/customers/{customer}/archive" },
  "other languages": { statement: "Benutzer können Rechnungen herunterladen. 您可以邀请团队成员。" },
  "names of products": { statement: "Sign in with GitHub or connect Salesforce, on an iPhone too." },
  limits: { statement: "Up to 10 people, 25 MB each.", values: [{ name: "File size", value: "25 MB" }] },
};

export async function checkSafety(): Promise<void> {
  const snapshot = await snapshotOf(CODE);
  const cases = {
    ...Object.fromEntries(Object.entries(HELD).map(([name, [change]]) => [name, change])),
    ...FINE,
  };
  const facts = Object.entries(cases).map(([id, change]) => ({ id, fact: { ...FACT, ...change }, why: "" }));
  facts.push({ id: "why", fact: FACT, why: `${PLAN}.` });
  const { blocked, labelsNotFound } = await checkFacts(facts, snapshot);

  for (const [name, [, reason]] of Object.entries(HELD)) {
    expect(`held back: ${name}`, blocked.get(name)?.includes(reason) || blocked.get(name), true);
  }
  expect("held back: the sentence that says why", blocked.get("why"), [
    "copied comment",
    "name in a comment",
  ]);
  for (const name of Object.keys(FINE)) expect(`let through: ${name}`, blocked.get(name), undefined);

  const labels = ["Send invite", "Up to 10 people", "The invitation was sent", "Buy now"];
  const result = await checkFacts([{ id: "labels", fact: { ...FACT, labels }, why: "" }], snapshot);
  expect("a label that is on no screen is reported", result.labelsNotFound.get("labels"), ["Buy now"]);
  expect("a label on a screen is not", labelsNotFound.get("words on the screen"), undefined);
}
