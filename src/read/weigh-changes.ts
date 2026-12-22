/**
 * Every changed fact has to be approved again by a person. This asks once more, looking only at the old and the new text,
 * whether that is worth it: with the code in view, a reader tends to correct what a customer would never miss.
 */
import { WEIGHED, type WeighedAnswer } from "./answers.ts";
import { fenced, promptFrom } from "./prompt.ts";
import { askSafely } from "./read-units.ts";
import { plainFact, type Reading, type ToldFact } from "./reading.ts";
import { forEachTogether, groupsOf } from "./together.ts";

const CHANGES_AT_ONCE = 40;

/** `weighed`: ids that were weighed before and need no second look; the new ones are added. */
export async function weighChanges(reading: Reading, weighed: Set<string>): Promise<void> {
  const isCorrected = ({ id, change }: ToldFact) =>
    change === "meaning" && reading.known.has(id) && !weighed.has(id);
  const changed = [...reading.told.values()].filter(isCorrected);
  for (const { id } of changed) weighed.add(id);
  await forEachTogether(
    groupsOf(changed, () => 1, CHANGES_AT_ONCE),
    async (group) => {
      // Without an answer the changes stay as they are.
      await askSafely(reading, () => weigh(reading, group));
    },
  );
}

async function weigh(reading: Reading, group: ToldFact[]): Promise<void> {
  const lines = group.map(({ id, fact, why }, index) => {
    const old = plainFact(reading.known.get(id)!);
    return `c${index + 1}: ${JSON.stringify({ why, old, new: fact })}`;
  });
  const answer = await reading.reader.ask<WeighedAnswer>({
    name: "weigh",
    rules: promptFrom("reader"),
    ask: promptFrom("weigh", { changes: fenced("facts", lines.join("\n")), news: newsText(reading) }),
    answer: WEIGHED,
    effort: "medium",
  });
  for (const ref of answer.keep_old) {
    const told = group[Number(ref.replace(/^c/, "")) - 1];
    if (!told) continue;
    told.fact = plainFact(reading.known.get(told.id)!);
    told.change = "same";
    told.why = "";
    told.checked = !reading.unchecked.has(told.id);
  }
}

/** A new rule that one of the news tells needn't be told by every fact it touches. */
function newsText(reading: Reading): string {
  const news = [...reading.told.values()]
    .filter(({ change }) => change === "new")
    .map(({ fact }) => fact.statement);
  if (news.length === 0) return "";
  return `The person also gets these news of the same change:\n\n${fenced("facts", news.join("\n"))}\n\n`;
}
