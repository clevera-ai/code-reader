/**
 * Makes sure two ids never describe the same thing. Every new fact is compared with all others that share words with it:
 * known ones, ones that left the code earlier, and other new ones. A model decides whether two say the same; the known
 * fact always keeps its id, and the new one gives it its text or is dropped.
 */
import type { Evidence, Fact, KnownFact } from "../types.ts";
import { MATCHES, type MatchesAnswer } from "./answers.ts";
import { isSameText, tidyWhy } from "./fact-text.ts";
import { LikenessIndex, wordsOfFact } from "./likeness.ts";
import { factLine, fenced, promptFrom } from "./prompt.ts";
import { plainFact, type Reading, tell, type ToldFact } from "./reading.ts";
import { succeeds } from "./read-units.ts";
import { forEachTogether, groupsOf } from "./together.ts";

const CANDIDATES_PER_FACT = 4;
const LEAST_LIKENESS = 0.3;
const PAIRS_AT_ONCE = 60;

interface Other {
  id: string;
  fact: Fact;
}

interface Question {
  fresh: ToldFact;
  others: Other[];
}

type Match = { id: string; verdict: "same" | "meaning"; why: string };

export async function matchNewFacts(reading: Reading): Promise<void> {
  const fresh = [...reading.told.values()].filter((told) => told.change === "new" && !told.compared);
  if (fresh.length === 0) return;
  const open: Question[] = [];
  const matches = new Map<string, Match>();
  for (const question of candidatesFor(reading, fresh)) {
    const exact = question.others.find(({ fact }) => isSameText(fact, question.fresh.fact));
    if (exact) matches.set(question.fresh.id, { id: exact.id, verdict: "same", why: "" });
    else if (question.others.length > 0) open.push(question);
    else question.fresh.compared = true;
  }
  const groups = groupsOf(open, ({ others }) => others.length, PAIRS_AT_ONCE);
  await forEachTogether(groups, async (group) => void (await succeeds(reading, () => decide(group))));
  mergeMatches(reading, fresh, matches);

  async function decide(group: Question[]): Promise<void> {
    for (const [id, match] of await askWhichMatch(reading, group)) matches.set(id, match);
    for (const { fresh } of group) fresh.compared = true;
  }
}

function candidatesFor(reading: Reading, fresh: ToldFact[]): Question[] {
  const position = new Map(fresh.map(({ id }, index) => [id, index]));
  const others: Other[] = [];
  for (const [id, fact] of reading.known) others.push({ id, fact: reading.told.get(id)?.fact ?? fact });
  for (const [id, fact] of reading.gone) if (!reading.told.has(id)) others.push({ id, fact });
  for (const told of reading.told.values()) if (told.change === "new") others.push(told);
  const index = new LikenessIndex(others, ({ fact }) => wordsOfFact(fact));
  return fresh.map((each, place) => {
    const like = index.like(wordsOfFact(each.fact), CANDIDATES_PER_FACT * 3, LEAST_LIKENESS);
    // Of two new facts only the later one asks about the earlier one, so a pair is judged once.
    const allowed = like.filter(({ item }) => (position.get(item.id) ?? -1) < place);
    return { fresh: each, others: allowed.slice(0, CANDIDATES_PER_FACT).map(({ item }) => item) };
  });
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

/** In reading order, so that a fact that others were merged into is settled before them. */
function mergeMatches(reading: Reading, fresh: ToldFact[], matches: Map<string, Match>): void {
  const mergedInto = new Map<string, string>();
  for (const each of fresh) {
    const match = matches.get(each.id);
    if (!match || !reading.told.has(each.id)) continue;
    const target = mergedInto.get(match.id) ?? match.id;
    const known = reading.known.get(target);
    const gone = reading.gone.get(target);
    if (known) giveToKnown(reading, each, known, match);
    else if (gone) bringBack(reading, each, gone, match);
    else if (!addPlace(reading, target, each)) continue;
    reading.told.delete(each.id);
    mergedInto.set(each.id, target);
  }
}

/** The other fact stays, and remembers that this code shows it too. */
function addPlace(reading: Reading, id: string, fresh: ToldFact): boolean {
  const told = reading.told.get(id);
  if (!told) return false;
  told.also = placesOf(told, fresh);
  return true;
}

function giveToKnown(reading: Reading, fresh: ToldFact, known: KnownFact, match: Match): void {
  if (addPlace(reading, known.id, fresh)) return;
  const home = reading.homes.get(known.id);
  const isInDoubt = !home || reading.doubts.has(known.id) || reading.units.get(home.unit)?.state !== "read";
  if (match.verdict === "same" && !isInDoubt) {
    reading.homes.set(known.id, { ...home, also: placesOf(home, fresh) });
    return;
  }
  const { unit, files } = isInDoubt ? fresh : home;
  const also = home ? placesOf({ ...home, unit }, fresh) : [];
  const text = plainFact(known);
  if (match.verdict === "same") {
    tell(reading, { id: known.id, fact: text, change: "same", why: "", unit, files, also });
    return;
  }
  // The place names were written by someone who didn't see the known fact; they are not a change.
  const fact = { ...fresh.fact, area: text.area, screen: text.screen, route: text.route || fresh.fact.route };
  const checked = fresh.checked;
  tell(reading, { id: known.id, fact, change: "meaning", why: match.why, unit, files, also, checked });
}

/** A fact that left the code earlier is there again, for example after a revert. Clevera still has it, with its decision. */
function bringBack(reading: Reading, fresh: ToldFact, gone: KnownFact & Evidence, match: Match): void {
  if (addPlace(reading, gone.id, fresh)) return;
  const fact = match.verdict === "same" ? plainFact(gone) : fresh.fact;
  const why = match.why || "This is in the app again.";
  const { unit, files, also, checked } = fresh;
  tell(reading, { id: gone.id, fact, change: "meaning", why, unit, files, also, checked });
}

function placesOf(place: Evidence, fresh: ToldFact): string[] {
  const units = new Set([...(place.also ?? []), fresh.unit, ...fresh.also]);
  units.delete(place.unit);
  return [...units];
}
