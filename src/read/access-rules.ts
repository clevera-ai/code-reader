/**
 * Works out who may do what, before anything else is read. The files of a screen rarely show the whole rule: the server
 * decides it, in files that no screen names. So one question brings all code together that decides or asks it, and the
 * answer goes along with every unit. Later runs only ask about code that changed.
 */
import { type AccessCode, accessCodeOf } from "../select/access-code.ts";
import type { AccessRule } from "../types.ts";
import { RULES, type RulesAnswer } from "./answers.ts";
import { shorten } from "./fact-text.ts";
import { LikenessIndex, wordsOf } from "./likeness.ts";
import { fenced, promptFrom } from "./prompt.ts";
import { askSafely } from "./read-units.ts";
import { type Reading, waitingUnits } from "./reading.ts";
import { groupsOf } from "./together.ts";

/** Policies, roles and plans go along with every question; the others are what they are asked about. */
const MOST_TOKENS_OF_RULES = 40_000;
const MOST_TOKENS_AT_ONCE = 60_000;
/** They are sent with every question about code, so they stay short. */
const MOST_RULES = 200;
const MOST_CHARACTERS = 300;

export async function findAccessRules(reading: Reading): Promise<void> {
  if (waitingUnits(reading).length === 0 && reading.lookAgain.size === 0) return;
  const { skip, rules: before } = reading.plan;
  const isSkipped = (file: string) => skip.some(({ path }) => file === path || file.startsWith(`${path}/`));
  const code = accessCodeOf(reading.snapshot, (path) => !isSkipped(path));
  const hashes = Object.fromEntries(code.map(({ path, hash }) => [path, hash]));
  const isSame = (path: string) => path in hashes && hashes[path] === before.hashes[path];
  const kept = before.rules.filter(({ files }) => files.every(isSame));
  // A rule that rests on several files is worked out again with all of them in view.
  const again = new Set(before.rules.filter((rule) => !kept.includes(rule)).flatMap(({ files }) => files));
  const open = code.filter(({ path }) => !isSame(path) || again.has(path));
  if (open.length === 0) {
    reading.plan = { ...reading.plan, rules: { rules: kept, hashes } };
    return;
  }

  const rulesOf = groupsOf(
    code.filter(({ isWhole }) => isWhole),
    ({ tokens }) => tokens,
    MOST_TOKENS_OF_RULES,
  );
  const everywhere = rulesOf[0] ?? [];
  const asked = open.filter((each) => !everywhere.includes(each));
  const groups = groupsOf(asked, ({ tokens }) => tokens, MOST_TOKENS_AT_ONCE);
  const found = [...kept];
  for (const group of groups.length > 0 ? groups : [[]]) {
    // Without an answer the rules stay as they were, and the next run asks again.
    const isAnswered = await askSafely(reading, async () => {
      found.push(...(await askForRules(reading, [...everywhere, ...group], found)));
    });
    if (!isAnswered) return;
  }
  reading.plan = { ...reading.plan, rules: { rules: found.slice(0, MOST_RULES), hashes } };
}

async function askForRules(reading: Reading, code: AccessCode[], known: AccessRule[]): Promise<AccessRule[]> {
  const blocks = code.map(({ path, text }) => fenced("file", `path: ${path}\n${text}`));
  const lines = known.map(({ what, who }) => `- ${what}: ${who}`);
  const answer = await reading.reader.ask<RulesAnswer>({
    name: "rules",
    rules: promptFrom("reader"),
    ask: promptFrom("rules", {
      code: blocks.join("\n\n"),
      known:
        lines.length === 0
          ? ""
          : `\nThese rules are known. Don't repeat them:\n\n${fenced("rules", lines.join("\n"))}\n`,
    }),
    answer: RULES,
    effort: "high",
  });
  const paths = new Set(code.map(({ path }) => path));
  return answer.rules.map(({ what, who, files }) => ({
    what: shorten(what, MOST_CHARACTERS),
    who: shorten(who, MOST_CHARACTERS),
    files: files.filter((path) => paths.has(path)),
  }));
}

const RULES_PER_TEXT = 3;
const LEAST_LIKENESS = 0.2;

/** The code behind the rules that a text seems to be about, for whoever has to be sure. */
export function ruleFilesFor(reading: Reading, text: string): string[] {
  const index = new LikenessIndex(reading.plan.rules.rules, ({ what }) => wordsOf(what));
  const like = index.like(wordsOf(text), RULES_PER_TEXT, LEAST_LIKENESS, "item");
  return [...new Set(like.flatMap(({ item }) => item.files))];
}
