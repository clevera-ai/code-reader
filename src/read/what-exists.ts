/**
 * Which roles, plans, teams, editions and modes a customer of this app can really get. Code outlives what it was written for: a
 * product that dropped its teams still checks team roles in a hundred places, and a reader of any of them would write about
 * teams. So this is worked out once: the reader names what the code speaks of, asks for the lines that would create each, gets
 * them, and decides. The answer goes along with every unit and every proof.
 */
import { codeAbout } from "../select/code-about.ts";
import { placesNaming } from "../select/find-lines.ts";
import { shortHash } from "../select/hash.ts";
import { ACCESS } from "../select/subjects.ts";
import type { AppRules, KnownRules } from "../types.ts";
import { EXISTING, type ExistingAnswer } from "./answers.ts";
import { fenced, promptFrom, ruleLines } from "./prompt.ts";
import { askSafely } from "./read-units.ts";
import type { Reading } from "./reading.ts";
import { groupsOf } from "./together.ts";

const ROUNDS = 3;
const NAMES_A_ROUND = 12;
/** Whole files with roles and plans in them; the rules sum up the rest. */
const MOST_TOKENS = 40_000;
/** Under this name the hash of what every question starts with is kept. No code has a name with a space. */
const START = "the start";

export async function findWhatExists(reading: Reading, appRules: AppRules): Promise<KnownRules> {
  const before = appRules.existing;
  const { about } = reading.snapshot;
  const code = codeWithRoles(reading);
  const start = {
    about:
      about.length === 0
        ? ""
        : `\nWhat its documents say. They may be out of date, but what they call removed or not included counts:\n\n${about.map(({ path, text }) => fenced("document", `${path}\n${text}`)).join("\n\n")}\n`,
    access: fenced("rules", ruleLines(appRules.access.rules)),
    code: code.map(({ path, text }) => fenced("file", `path: ${path}\n${text}`)).join("\n\n"),
  };
  if (about.length + code.length + appRules.access.rules.length === 0) return before;
  // A new layout changes nothing about what there is.
  const hashWithoutLayout = (text: string) => shortHash(text.replace(/\s+/g, " "));
  const texts = about.map(({ path, text }) => `${path}\n${text}`);
  const startHash = hashWithoutLayout([...texts, ruleLines(appRules.access.rules)].join("\n"));
  const hashOf = (name: string) => hashWithoutLayout(linesNaming(reading, name));
  const isSame = Object.entries(before.hashes).every(
    ([name, hash]) => hash === (name === START ? startHash : hashOf(name)),
  );
  if (START in before.hashes && isSame) return before;

  const found = new Map<string, string>();
  let answer: ExistingAnswer = { things: [], look_up: [] };
  for (let round = 1; round <= ROUNDS; round++) {
    const isLast = round === ROUNDS;
    const isAnswered = await askSafely(reading, async () => {
      answer = await ask(reading, start, found, isLast);
    });
    // The next run asks again.
    if (!isAnswered) return before;
    const wanted = answer.look_up.filter((name) => !found.has(name)).slice(0, NAMES_A_ROUND);
    if (wanted.length === 0) break;
    for (const name of wanted) found.set(name, linesNaming(reading, name));
  }
  const hashes = [...found.keys()].map((name) => [name, hashOf(name)] as const);
  return {
    rules: answer.things.map(({ what, is_there, rule, files }) => ({
      what,
      rule: is_there ? rule : `Not there: ${rule.replace(/^not there[.:;,]?\s*/i, "")}`,
      files: files.filter((path) => reading.snapshot.files.has(path)),
    })),
    hashes: { [START]: startHash, ...Object.fromEntries(hashes) },
  };
}

function codeWithRoles({ snapshot, plan }: Reading) {
  const isSkipped = (file: string) =>
    plan.skip.some(({ path }) => file === path || file.startsWith(`${path}/`));
  const whole = codeAbout(ACCESS, snapshot, (path) => !isSkipped(path)).filter(({ isWhole }) => isWhole);
  return groupsOf(whole, ({ tokens }) => tokens, MOST_TOKENS)[0] ?? [];
}

const linesNaming = (reading: Reading, name: string): string =>
  placesNaming(name, reading.snapshot, () => false)
    .map(({ path, lines }) => `path: ${path}\n${lines}`)
    .join("\n\n");

function ask(
  reading: Reading,
  start: Record<string, string>,
  found: Map<string, string>,
  isLast: boolean,
): Promise<ExistingAnswer> {
  const lines = [...found].map(([name, text]) =>
    text === "" ? `Nothing in the code names ${name}.` : fenced("found", `lines naming ${name}\n\n${text}`),
  );
  return reading.reader.ask<ExistingAnswer>({
    name: "existing",
    rules: promptFrom("reader"),
    ask: promptFrom("existing", {
      ...start,
      found: lines.length === 0 ? "" : `\nWhat you asked to see:\n\n${lines.join("\n\n")}\n`,
      last: isLast ? promptFrom("existing-last") : "",
    }),
    answer: EXISTING,
    // To name what to look for takes less thought than to decide, and everything waits for this.
    effort: found.size === 0 ? "medium" : "high",
  });
}
