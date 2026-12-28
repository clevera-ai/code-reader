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
    // Invite a teammate only when Quellmark has paid. SeatReconciler counts in KiB, see onArrowUp and ArrowUp.
    // Share by link, Receive by link
    <Button title="Share by link" /> <Button title="Receive by link" />
    const services = { deepseek: 'DeepSeek' }; use(Lab.DeepSeek); remove(seat(s) from the team);
    confirm("Delete the chosen seat(s) from the team?"); const SERVER = "10.20.0.7", GROUP = "224.0.0.167";
    toast("The invitation was sent"); <Route path="/team/:id/edit" />`,
  "app/views/team.html.erb": "<%# the quota is really nine hundred for old customers %><b>Members</b>",
  "lib/ledger.py":
    '"""Never tell anybody that seats are not counted at night."""\nMAX_SEATS = 5\nseats_team = 1\nclass BillingLedgerSync: pass',
  "app/TeamMembers.php": "<?php\nuse App\\Models\\TeamMembers;\nclass TeamMembers {}",
  "routes/web.php": "Route::get('customers/{customer}/archive', $x); $secretMargin = 5;",
  "src/Billing/SeatReconciler.vue": "<template><b>Seats</b></template>",
  "ios/TeamViewController.swift": "class TeamViewController { /* Ask Wilhelmina about the grace period */ }",
};

/** A tool's help, and an internal console command that uses no such library. */
const TOOL: Record<string, string> = {
  "go.mod": "module example.com/tool",
  "cmd/root.go": `package cmd
import "github.com/spf13/cobra"
// The nightly_ledger is only for us.
var root = &cobra.Command{Use: "tool", Long: heredoc.Docf(\`Set %[1]sTOOL_TOKEN%[1]s, see https://wiki.tool.internal\`, "x")}
func init() { root.Flags().StringVarP(&repo, "repo", "R", "", "Select another repository using the [HOST/]OWNER/REPO format") }
var hidden_margin = os.Getenv("TOOL_DEBUG_KEY")`,
  "app/Console/Recount.php":
    "<?php class Recount { $description = 'Recount seat_total for everyone'; $x = seat_total; }",
};
/** A tool in Ruby, whose help is made of `desc` and `subcommand`. */
const RUBY_TOOL: Record<string, string> = {
  "lib/cli/ip_blocks.rb": `class IpBlocks < Base
  desc 'add IP...', 'Block an address'
  def add(*addresses) = seat_total(addresses)
end`,
  "lib/cli/main.rb": `class Main < Base
  desc 'ip_blocks SUBCOMMAND', 'Manage blocked addresses'
  subcommand 'ip_blocks', IpBlocks
end`,
};
const TOOL_CASES: Record<string, [statement: string, isSafe: boolean]> = {
  "variable that the help names": ["Set TOOL_TOKEN to sign in.", true],
  "format that the help shows": ["Select another repository using the [HOST/]OWNER/REPO format.", true],
  "variable that the help doesn't name": ["Set TOOL_DEBUG_KEY to see more.", false],
  "name in a comment beside the help": ["The nightly_ledger runs.", false],
  "name in an internal command": ["It counts seat_total again.", false],
  "internal link in the help": ["See https://wiki.tool.internal for more.", false],
};

/** Shortcodes of a WordPress plugin: customers type them, and what they are given, into their pages. */
const SHORTCODES: Record<string, string> = {
  "includes/form.php": `<?php class Form {
  const TAG = 'booking_form';
  const TABLE = 'booking_rows';
  function __construct() { add_shortcode( self::TAG, [ $this, 'render' ] ); }
  function render( $given ) { $atts = shortcode_atts( self::defaults(), $given ); $row = $this->load( $row['guest_total'] ); return $atts['button_url']; }
}`,
  "includes/ledger.php":
    "<?php const TAG = 'nightly_ledger'; do_action( 'ledger_done', $atts['night_shift'] );",
};
const SHORTCODE_CASES: Record<string, [statement: string, isSafe: boolean]> = {
  "a shortcode": ["Add [booking_form] to a page to show the form.", true],
  "what it is given": ["Set button_url to send people elsewhere.", true],
  "another constant beside it": ["Bookings are in booking_rows.", false],
  "a name in the code beside it": ["It adds up guest_total.", false],
  "a constant in a file without shortcodes": ["The nightly_ledger runs.", false],
  "a value in a file without shortcodes": ["Set night_shift to run it later.", false],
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
  needs: [],
  available: true,
  gate: "none",
};

const HELD: Record<string, [Partial<Fact>, reason: string]> = {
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
  "class whose words are on the screen": [{ area: "TeamMembers" }, "name in the code"],
  "address of a machine": [{ statement: "The server is 10.20.0.7." }, "internal host"],
  "comment that begins with a label": [
    { statement: "Invite a teammate only when Quellmark has paid." },
    "copied comment",
  ],
  "column whose words are on the screen": [
    { values: [{ name: "Sort", value: "seats_team" }] },
    "name in the code",
  ],
  "invisible signs": [{ statement: "People can\u200b be invited." }, "invisible signs"],
};

/** These are no address of a page, so the address is dropped and the fact goes without it. */
const WRONG_ADDRESSES: Record<string, string> = {
  "file path": "src/pages/Team.tsx",
  key: `/${KEY}`,
  "hidden message": "/the-owner-is-petra",
  code: "PLANS.find((entry) => entry.name)",
  "path of a source file": "/src/Billing/SeatReconciler",
  "source folder": "/src/Billing/",
  variable: "/secretMargin",
  "two addresses": "/team; /team/{id}/edit",
};

const FINE: Record<string, Partial<Fact>> = {
  "plain sentence": {},
  "words on the screen": {
    statement: 'Select "Invite a teammate", then "Send invite".',
    labels: ["Send invite"],
  },
  "address on the screen": { statement: "Write to help@shop.test." },
  "example address": { statement: "Enter an address such as jane@example.com." },
  "name of a language": { statement: "English is the default language." },
  "address of no machine": { statement: "Multicast address is 224.0.0.167 by default." },
  "units and keys": { statement: "Press ArrowUp. A file can have 16 KiB." },
  "name of a service in a list": { statement: "Provider offers DeepSeek." },
  "text on screen with brackets": { statement: 'Confirm "Delete the chosen seat(s) from the team?" first.' },
  "comment that only names labels": { statement: "It is in Share by link and Receive by link." },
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

  const addresses = Object.entries(WRONG_ADDRESSES).map(([id, route]) => ({
    id,
    fact: { ...FACT, route },
    why: "",
  }));
  const { wrongRoutes } = await checkFacts(addresses, snapshot);
  for (const name of Object.keys(WRONG_ADDRESSES)) {
    expect(`dropped as address: ${name}`, wrongRoutes.has(name), true);
  }

  const toolFacts = Object.entries(TOOL_CASES).map(([id, [statement]]) => ({
    id,
    fact: { ...FACT, statement },
    why: "",
  }));
  const { safe } = await checkFacts(toolFacts, await snapshotOf(TOOL));
  for (const [name, [, isSafe]] of Object.entries(TOOL_CASES))
    expect(`command-line tool: ${name}`, safe.has(name), isSafe);

  const rubyFacts = ["Run ip_blocks add with an address.", "It uses seat_total."].map((statement) => ({
    id: statement,
    fact: { ...FACT, statement },
    why: "",
  }));
  const ruby = await checkFacts(rubyFacts, await snapshotOf(RUBY_TOOL));
  expect("command-line tool in Ruby: only its commands", [...ruby.safe], [rubyFacts[0].id]);

  const typed = Object.entries(SHORTCODE_CASES).map(([id, [statement]]) => ({
    id,
    fact: { ...FACT, statement },
    why: "",
  }));
  const shortcodes = await checkFacts(typed, await snapshotOf(SHORTCODES));
  for (const [name, [, isSafe]] of Object.entries(SHORTCODE_CASES))
    expect(`shortcode: ${name}`, shortcodes.safe.has(name), isSafe);

  const screens = await checkFacts(
    ["TeamMembers", "Members"].map((screen) => ({ id: screen, fact: { ...FACT, screen }, why: "" })),
    snapshot,
  );
  expect("a screen with its name from the code is dropped", [...screens.wrongScreens], ["TeamMembers"]);
  expect("the fact goes without it", screens.safe.size, 2);

  const labels = ["Send invite", "Up to 10 people", "The invitation was sent", "Buy now"];
  const result = await checkFacts([{ id: "labels", fact: { ...FACT, labels }, why: "" }], snapshot);
  expect("a label that is on no screen is reported", result.labelsNotFound.get("labels"), ["Buy now"]);
  expect("a label on a screen is not", labelsNotFound.get("words on the screen"), undefined);
}
