/**
 * Works out, before anything else is read, what holds for the whole app: who may do what, how a customer gets to each part and
 * what hides it, and which button keeps a change. The files of one screen rarely show it. So one question for each brings all
 * code together that decides it, and the answer goes along with every unit. Later runs only ask about code that changed. What
 * there really is of roles, plans and the like builds on this (`what-exists.ts`).
 */
import { type CodeAbout, codeAbout } from "../select/code-about.ts";
import { ACCESS, SAVING, SECTIONS, type Subject } from "../select/subjects.ts";
import type { AppRule, AppRules, KnownRules } from "../types.ts";
import { RULES, type RulesAnswer } from "./answers.ts";
import { shorten } from "./fact-text.ts";
import { LikenessIndex, wordsOf } from "./likeness.ts";
import { fenced, promptFrom, ruleLines } from "./prompt.ts";
import { askSafely } from "./read-units.ts";
import { type Reading, waitingUnits } from "./reading.ts";
import { groupsOf } from "./together.ts";
import { findWhatExists } from "./what-exists.ts";

/** Whole files about the subject go along with every question; the others are what they are asked about. */
const MOST_TOKENS_OF_RULES = 40_000;
const MOST_TOKENS_AT_ONCE = 60_000;
/** They are sent with every question about code, so they stay short. */
const MOST_RULES = 250;
const MOST_CHARACTERS = 300;

type Asked = Exclude<keyof AppRules, "existing">;
const SUBJECTS: { name: Asked; subject: Subject }[] = [
  { name: "access", subject: ACCESS },
  { name: "sections", subject: SECTIONS },
  { name: "saving", subject: SAVING },
];

export async function findAppRules(reading: Reading): Promise<void> {
  if (waitingUnits(reading).length === 0 && reading.lookAgain.size === 0) return;
  const found = await Promise.all(
    SUBJECTS.map(async ({ name, subject }) => [name, await rulesAbout(reading, name, subject)] as const),
  );
  const appRules: AppRules = { ...reading.plan.appRules, ...Object.fromEntries(found) };
  appRules.existing = await findWhatExists(reading, appRules);
  reading.plan = { ...reading.plan, appRules };
}

/** The rules as they are now. Without an answer they stay as they were, and the next run asks again. */
async function rulesAbout(reading: Reading, name: Asked, subject: Subject): Promise<KnownRules> {
  const { skip, appRules } = reading.plan;
  const before = appRules[name];
  const isSkipped = (file: string) => skip.some(({ path }) => file === path || file.startsWith(`${path}/`));
  const code = codeAbout(subject, reading.snapshot, (path) => !isSkipped(path));
  const hashes = Object.fromEntries(code.map(({ path, hash }) => [path, hash]));
  const isSame = (path: string) => path in hashes && hashes[path] === before.hashes[path];
  const kept = before.rules.filter(({ files }) => files.every(isSame));
  // A rule that rests on several files is worked out again with all of them in view.
  const again = new Set(before.rules.filter((rule) => !kept.includes(rule)).flatMap(({ files }) => files));
  const open = code.filter(({ path }) => !isSame(path) || again.has(path));
  if (open.length === 0) return { rules: kept, hashes };

  const whole = groupsOf(
    code.filter(({ isWhole }) => isWhole),
    ({ tokens }) => tokens,
    MOST_TOKENS_OF_RULES,
  );
  const everywhere = whole[0] ?? [];
  const asked = open.filter((each) => !everywhere.includes(each));
  const groups = groupsOf(asked, ({ tokens }) => tokens, MOST_TOKENS_AT_ONCE);
  const found = [...kept];
  for (const group of groups.length > 0 ? groups : [[]]) {
    const isAnswered = await askSafely(reading, async () => {
      found.push(...(await askForRules(reading, name, [...everywhere, ...group], found)));
    });
    if (!isAnswered) return before;
  }
  return { rules: found.slice(0, MOST_RULES), hashes };
}

async function askForRules(
  reading: Reading,
  name: string,
  code: CodeAbout[],
  known: AppRule[],
): Promise<AppRule[]> {
  const blocks = code.map(({ path, text }) => fenced("file", `path: ${path}\n${text}`));
  const answer = await reading.reader.ask<RulesAnswer>({
    name: "rules",
    rules: promptFrom("reader"),
    ask: promptFrom(`rules-${name}`, {
      code: blocks.join("\n\n"),
      known:
        known.length === 0
          ? ""
          : `\nThese are known. Don't repeat them:\n\n${fenced("rules", ruleLines(known))}\n`,
    }),
    answer: RULES,
    effort: "high",
  });
  const paths = new Set(code.map(({ path }) => path));
  return answer.rules.map(({ what, rule, files }) => ({
    what: shorten(what, MOST_CHARACTERS),
    rule: shorten(rule, MOST_CHARACTERS),
    files: files.filter((path) => paths.has(path)),
  }));
}

const RULES_PER_TEXT = 3;
const LEAST_LIKENESS = 0.2;

/** The code behind the rules that a text seems to be about, for whoever has to be sure. */
export function ruleFilesFor(reading: Reading, text: string): string[] {
  const { access, sections, saving } = reading.plan.appRules;
  const files = [access, sections, saving].flatMap(({ rules }) => {
    const index = new LikenessIndex(rules, ({ what }) => wordsOf(what));
    return index
      .like(wordsOf(text), RULES_PER_TEXT, LEAST_LIKENESS, "item")
      .flatMap(({ item }) => item.files);
  });
  return [...new Set(files)];
}
