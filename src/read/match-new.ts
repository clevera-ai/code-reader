/**
 * Makes sure two ids never describe the same thing. Every new fact is compared with all others that share words with it:
 * known ones, ones that left the code earlier, and other new ones. A model decides whether two say the same. The known fact
 * keeps its id and its text, and the new one is dropped; only a known fact that wasn't found in the code takes the new text.
 */
import type { Evidence, KnownFact } from "../types.ts";
import { MATCHES, type MatchesAnswer } from "./answers.ts";
import { askAboutContested, type Contested } from "./contested.ts";
import { isSameText, tidyWhy } from "./fact-text.ts";
import { joinGroup } from "./join-news.ts";
import { LikenessIndex, wordsOfFact } from "./likeness.ts";
import { candidatesFor, LEAST_LIKENESS, LOOKED_UP, type Question } from "./match-candidates.ts";
import { factLine, fenced, promptFrom } from "./prompt.ts";
import { elsewhereOf } from "./other-code.ts";
import { plainFact, type Reading, tell, type ToldFact } from "./reading.ts";
import { askSafely } from "./read-units.ts";
import { forEachTogether, groupsOf } from "./together.ts";

const PAIRS_AT_ONCE = 80;

type Match = { id: string; verdict: "same" | "adds" | "meaning"; why: string };

/** `among`: on a first reading, new facts that repeat each other are joined with more care by `join-repeats.ts`. */
export async function matchNewFacts(reading: Reading, among: "known" | "all" = "all"): Promise<void> {
  compareAgainWithRewritten(reading);
  const fresh = [...reading.told.values()].filter((told) => told.change === "new" && !told.compared);
  if (fresh.length === 0) return;
  const open: Question[] = [];
  const matches = new Map<string, Match>();
  const compared: ToldFact[] = [];
  for (const question of candidatesFor(reading, fresh, among)) {
    const exact = question.others.find(({ fact }) => isSameText(fact, question.fresh.fact));
    if (exact) matches.set(question.fresh.id, { id: exact.id, verdict: "same", why: "" });
    if (exact || question.others.length === 0) compared.push(question.fresh);
    else open.push(question);
  }
  const groups = groupsOf(open, ({ others }) => others.length, PAIRS_AT_ONCE);
  await forEachTogether(groups, async (group) => {
    await askSafely(reading, () => decide(group));
  });
  // Marked and merged without a pause between: a checkpoint of the one without the other would lose the match for ever.
  for (const each of compared) each.compared = true;
  const contested = mergeMatches(reading, fresh, matches);
  const { inDoubt, unanswered } = await askAboutContested(reading, contested);
  const isOpen = new Set(unanswered.map((each) => each.fresh));
  const settled = contested.filter((each) => !isOpen.has(each.fresh));
  // What only adds to a known fact doesn't show that the fact itself is still there, and doesn't replace it.
  const others = settled.filter(({ addsToIt }) => !addsToIt);
  for (const each of inDoubt.filter((one) => others.includes(one))) {
    giveText(reading, each.fresh, reading.known.get(each.id)!, matches.get(each.fresh.id)!);
  }
  for (const { id, fresh: each } of others) {
    addPlace(reading, id, each);
    reading.told.delete(each.id);
  }
  await dropWhatWasTakenIn(
    reading,
    settled.filter(({ addsToIt }) => addsToIt),
  );

  async function decide(group: Question[]): Promise<void> {
    for (const [id, match] of await askWhichMatch(reading, group)) matches.set(id, match);
    compared.push(...group.map(({ fresh }) => fresh));
  }
}

/** A known fact may have got the text of a new one after they were compared. */
function compareAgainWithRewritten(reading: Reading): void {
  const facts = [...reading.told.values()];
  const news = new LikenessIndex(
    facts.filter(({ change }) => change === "new"),
    ({ fact }) => wordsOfFact(fact),
  );
  for (const known of facts.filter(({ change, compared }) => change !== "new" && !compared)) {
    known.compared = true;
    for (const { item } of news.like(wordsOfFact(known.fact), LOOKED_UP, LEAST_LIKENESS))
      item.compared = false;
  }
}

/** News that a known fact lacked is dropped when the corrected fact tells it now, else it stays a fact of its own. */
async function dropWhatWasTakenIn(reading: Reading, additions: Contested[]): Promise<void> {
  const news = additions.map(({ fresh }) => fresh);
  for (const each of news) each.compared = true;
  const corrected = additions
    .map(({ id }) => reading.told.get(id))
    .filter((told) => told !== undefined && told.change === "meaning") as ToldFact[];
  if (corrected.length === 0) return;
  await askSafely(reading, () => joinGroup(reading, news, [...new Set(corrected)]));
}

async function askWhichMatch(reading: Reading, group: Question[]): Promise<Map<string, Match>> {
  const others = new Map<string, Match["id"]>();
  const blocks: string[] = [];
  for (const [index, { fresh, others: candidates }] of group.entries()) {
    const lines = candidates.map(({ id, fact }, place) => {
      const ref = `n${index + 1}.${place + 1}`;
      others.set(ref, id);
      return factLine(ref, plainFact(fact));
    });
    blocks.push([`New ${factLine(`n${index + 1}`, fresh.fact)}`, "Others:", ...lines].join("\n"));
  }
  const answer = await reading.reader.ask<MatchesAnswer>({
    name: "match",
    rules: promptFrom("reader"),
    ask: promptFrom("match", { pairs: fenced("facts", blocks.join("\n\n")) }),
    answer: MATCHES,
    effort: "medium",
  });
  const matches = new Map<string, Match>();
  for (const { ref, same_as, verdict, why } of answer.matches) {
    const question = group[Number(ref.replace(/^n/, "")) - 1];
    const id = others.get(same_as);
    // Only one of the candidates it was shown for this very fact counts.
    if (question?.others.some((other) => other.id === id) && id) {
      matches.set(question.fresh.id, { id, verdict, why: tidyWhy(why) });
    }
  }
  return matches;
}

/**
 * In reading order, so that a fact that others were merged into is settled before them. Gives back the pairs that can't both
 * be right; until the reader has looked, their new facts count as not compared.
 */
function mergeMatches(reading: Reading, fresh: ToldFact[], matches: Map<string, Match>): Contested[] {
  const mergedInto = new Map<string, string>();
  const contested: Contested[] = [];
  for (const each of fresh) {
    const match = matches.get(each.id);
    if (!match || !reading.told.has(each.id)) continue;
    const target = mergedInto.get(match.id) ?? match.id;
    const known = reading.known.get(target);
    const gone = reading.gone.get(target);
    // Both can be true, so both stay. Only in an update the news may be what a known fact lacks now.
    if (match.verdict === "adds" && !(known && reading.hasOldCode)) continue;
    if (known && isContested(reading, known, match)) {
      each.compared = false;
      contested.push({ id: target, fresh: each, addsToIt: match.verdict === "adds" });
    } else {
      if (known) giveToKnown(reading, each, known, match);
      else if (gone) bringBack(reading, each, gone, match);
      else if (!addPlace(reading, target, each)) continue;
      reading.told.delete(each.id);
    }
    // One that adds to a known fact is another point: what repeats it belongs to it, not to the known fact.
    if (match.verdict !== "adds") mergedInto.set(each.id, target);
  }
  return contested;
}

/** The new one says more, or nobody has found the known fact in the code in this reading. */
function isContested(reading: Reading, known: KnownFact, match: Match): boolean {
  return match.verdict === "adds" || (match.verdict === "meaning" && !reading.told.has(known.id));
}

/** The other fact stays, and remembers that this code shows it too. */
function addPlace(reading: Reading, id: string, fresh: ToldFact): boolean {
  const told = reading.told.get(id);
  if (!told) return false;
  told.also = placesOf(told, fresh);
  told.elsewhere = elsewhereOf(told, fresh);
  return true;
}

function giveToKnown(reading: Reading, fresh: ToldFact, known: KnownFact, match: Match): void {
  if (addPlace(reading, known.id, fresh)) return;
  const home = reading.homes.get(known.id);
  if (reading.doubts.has(known.id) || !home) giveText(reading, fresh, known, match);
  else
    reading.homes.set(known.id, {
      ...home,
      also: placesOf(home, fresh),
      elsewhere: elsewhereOf(home, fresh),
    });
}

/** The known fact wasn't found where it was, and the new one says where it is now, and what it says now. */
function giveText(reading: Reading, fresh: ToldFact, known: KnownFact, match: Match): void {
  if (addPlace(reading, known.id, fresh)) return;
  const home = reading.homes.get(known.id);
  const { unit, files, checked, changedLine } = fresh;
  const also = home ? placesOf({ ...home, unit }, fresh) : [];
  const elsewhere = elsewhereOf(home, fresh);
  const text = plainFact(known);
  if (match.verdict !== "meaning") {
    tell(reading, { id: known.id, fact: text, change: "same", why: "", unit, files, also, elsewhere });
    return;
  }
  // The place names were written by someone who didn't see the known fact; they are not a change.
  const fact = { ...fresh.fact, area: text.area, screen: text.screen, route: text.route || fresh.fact.route };
  const now = { fact, unit, files, also, elsewhere, checked, changedLine };
  tell(reading, { id: known.id, change: "meaning", why: match.why, ...now });
}

/** A fact that left the code earlier is there again, for example after a revert. Clevera still has it, with its decision. */
function bringBack(reading: Reading, fresh: ToldFact, gone: KnownFact & Evidence, match: Match): void {
  if (addPlace(reading, gone.id, fresh)) return;
  const fact = match.verdict !== "meaning" ? plainFact(gone) : fresh.fact;
  const why = match.why || "This is in the app again.";
  const { unit, files, also, elsewhere, checked, changedLine } = fresh;
  const now = { fact, unit, files, also, elsewhere, checked, changedLine };
  tell(reading, { id: gone.id, change: "meaning", why, ...now });
}

function placesOf(place: Evidence, fresh: ToldFact): string[] {
  const units = new Set([...(place.also ?? []), fresh.unit, ...fresh.also]);
  units.delete(place.unit);
  return [...units];
}
