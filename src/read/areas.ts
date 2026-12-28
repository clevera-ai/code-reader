/**
 * Two readers name the same part of the app differently, and facts from shared files often name none. New facts get the
 * name that is already in use. A known fact's area is never touched here: that would look like a change of the fact.
 */
import { AREAS, type AreasAnswer } from "./answers.ts";
import { shorten } from "./fact-text.ts";
import { fenced, promptFrom, shortNames } from "./prompt.ts";
import { askSafely } from "./read-units.ts";
import type { Reading, ToldFact } from "./reading.ts";
import { forEachTogether } from "./together.ts";

const GENERAL = "General";
const GROUPS_AT_ONCE = 150;
/** On a first reading, areas with this many facts are taken to be real menu items. */
const ESTABLISHED = 5;
const EXAMPLES = 3;
const MOST_AREAS_SHOWN = 400;

export async function placeAreas(reading: Reading): Promise<void> {
  const open = [...reading.told.values()].filter((told) => told.change === "new" && !told.placed);
  if (open.length === 0) return;
  spellAlike(reading, open);
  const inUse = areasInUse(reading, open);
  const groups = new Map<string, ToldFact[]>();
  for (const told of open) {
    if (inUse.has(told.fact.area)) {
      told.placed = true;
      continue;
    }
    const { area, screen } = told.fact;
    // Facts from shared files that name neither have nothing in common but that, and each is looked at by itself.
    const key = JSON.stringify(area !== "" ? [area] : screen !== "" ? ["", screen] : ["", "", told.id]);
    groups.set(key, [...(groups.get(key) ?? []), told]);
  }
  const keys = [...groups.keys()];
  const rounds = Array.from({ length: Math.ceil(keys.length / GROUPS_AT_ONCE) }, (_, index) =>
    keys.slice(index * GROUPS_AT_ONCE, (index + 1) * GROUPS_AT_ONCE),
  );
  await forEachTogether(rounds, async (round) => {
    const isDone = await askSafely(reading, () => place(reading, inUse, groups, round));
    if (!isDone) for (const key of round) giveArea(groups.get(key)!, undefined);
  });
}

/** "Event Types" is "Event types" when most facts call it that, or a known one does. */
function spellAlike(reading: Reading, open: ToldFact[]): void {
  const spellings = new Map<string, Map<string, number>>();
  const count = (area: string, weight: number) => {
    const ofArea = spellings.get(area.toLowerCase()) ?? new Map<string, number>();
    spellings.set(area.toLowerCase(), ofArea.set(area, (ofArea.get(area) ?? 0) + weight));
  };
  for (const { area } of reading.known.values()) count(area, open.length + 1);
  for (const { fact } of reading.told.values()) count(fact.area, 1);
  for (const told of open) {
    const [[area]] = [...spellings.get(told.fact.area.toLowerCase())!].sort((one, two) => two[1] - one[1]);
    told.fact = { ...told.fact, area };
  }
}

function areasInUse(reading: Reading, open: ToldFact[]): Map<string, number> {
  const count = new Map<string, number>();
  const seen = (area: string) => area !== "" && count.set(area, (count.get(area) ?? 0) + 1);
  for (const fact of reading.known.values()) seen(fact.area);
  for (const told of reading.told.values()) if (told.change === "new" && told.placed) seen(told.fact.area);
  if (count.size > 0) return count;
  for (const { fact } of open) seen(fact.area);
  return new Map([...count].filter(([, facts]) => facts >= ESTABLISHED));
}

async function place(
  reading: Reading,
  inUse: Map<string, number>,
  groups: Map<string, ToldFact[]>,
  keys: string[],
): Promise<void> {
  const names = shortNames(keys);
  const areas = [...inUse].sort((one, two) => two[1] - one[1]).slice(0, MOST_AREAS_SHOWN);
  const lines = keys.map((key) => {
    const facts = groups.get(key)!;
    const examples = facts.slice(0, EXAMPLES).map(({ fact }) => fact.statement);
    const { area, screen } = facts[0].fact;
    return `${names.refOf(key)}: ${JSON.stringify({ proposed: area, screen, facts: facts.length, examples })}`;
  });
  const answer = await reading.reader.ask<AreasAnswer>({
    name: "areas",
    rules: promptFrom("reader"),
    ask: promptFrom("areas", {
      areas: fenced("areas", areas.map(([area, facts]) => `${area} (${facts})`).join("\n")),
      groups: fenced("groups", lines.join("\n")),
    }),
    answer: AREAS,
    effort: "medium",
  });
  const chosen = new Map(answer.place.map(({ ref, area }) => [names.idOf(ref), shorten(area, 80)]));
  for (const key of keys) giveArea(groups.get(key)!, chosen.get(key));
}

/** Without a choice the fact keeps the area its reader gave it. */
function giveArea(facts: ToldFact[], area: string | undefined): void {
  for (const told of facts) {
    told.fact = { ...told.fact, area: area || told.fact.area || GENERAL };
    told.placed = true;
  }
}
