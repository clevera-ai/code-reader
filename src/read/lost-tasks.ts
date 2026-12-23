/**
 * A fact about a main task can get lost on the way: its proof failed, or it may not leave the run as it is worded. Before a
 * reading ends, every main task that no fact tells is written once more, from the code of its own unit, and proven like any
 * other fact.
 */
import { type TasksAgainAnswer, TASKS_AGAIN } from "./answers.ts";
import { newFactId, tidyFact } from "./fact-text.ts";
import { viewOf } from "./parts.ts";
import { fenced, promptFrom, sharedFiles, unitFiles } from "./prompt.ts";
import { prove } from "./prove.ts";
import { askSafely } from "./read-units.ts";
import { type MainTask, type Reading, tell, type ToldFact } from "./reading.ts";
import { forEachTogether, groupsOf } from "./together.ts";

const TASKS_AT_ONCE = 10;

interface Lost {
  task: MainTask;
  /** The fact about it that may not leave. */
  held: ToldFact | undefined;
}

/** `areChecked`: the second model is done, and what it said about the lost facts holds for these. */
export async function writeLostTasks(reading: Reading, areChecked = false): Promise<void> {
  const byUnit = Map.groupBy(lostTasks(reading), ({ task }) => task.unit);
  const groups = [...byUnit.values()].flatMap((lost) => groupsOf(lost, () => 1, TASKS_AT_ONCE));
  await forEachTogether(groups, async (lost) => {
    await askSafely(reading, () => writeAgain(reading, lost, areChecked));
  });
}

function lostTasks(reading: Reading): Lost[] {
  const facts = [...reading.told.values()].flatMap((told) => told.tasks.map((id) => ({ id, told })));
  const tellers = Map.groupBy(facts, ({ id }) => id);
  return [...reading.tasks.values()].flatMap((task) => {
    const told = (tellers.get(task.id) ?? []).map((each) => each.told);
    return told.some(({ held }) => held.length === 0) ? [] : [{ task, held: told[0] }];
  });
}

async function writeAgain(reading: Reading, lost: Lost[], areChecked: boolean): Promise<void> {
  const unit = reading.units.get(lost[0].task.unit);
  if (!unit) return;
  const written = new Map<string, Lost>();
  for (const { ref, fact: text } of await ask(reading, unit, lost)) {
    const each = lost[Number(ref.replace(/^t/, "")) - 1];
    const fact = tidyFact({ ...text, kind: "task" });
    if (!each || !fact || [...written.values()].includes(each)) continue;
    const id = newFactId();
    const { unit: place, files } = each.task;
    tell(reading, { id, fact, change: "new", why: "", unit: place, files, tasks: [each.task.id] });
    written.set(id, each);
  }
  const facts = [...written.keys()].map((id) => reading.told.get(id)!);
  await prove(
    reading,
    unit.id,
    facts.map((told) => ({ told })),
  );
  for (const [id, { held }] of written) {
    const told = reading.told.get(id);
    if (!told) continue;
    told.checked = areChecked;
    if (held) reading.told.delete(held.id);
  }
  // Asked twice is enough.
  const isTold = (task: MainTask) =>
    [...written].some(([id, each]) => each.task === task && reading.told.has(id));
  for (const { task } of lost) if (!isTold(task)) reading.tasks.delete(task.id);
}

async function ask(reading: Reading, unit: { id: string; files: string[] }, lost: Lost[]) {
  const lines = lost.map(({ task: { does, controls }, held }, index) => {
    const reasons = held?.held.join(", ") ?? "";
    const problem =
      reasons === ""
        ? ""
        : `It had something in it that must not be shown (${reasons}). Use a customer's words.`;
    return `t${index + 1}: ${JSON.stringify({ does, controls, problem })}`;
  });
  const size = unit.files.reduce((sum, path) => sum + (reading.snapshot.files.get(path)?.tokens ?? 0), 0);
  const files = lost.flatMap(({ task }) => task.files);
  const view = size <= reading.tokensAtOnce ? unit : viewOf(reading, unit, files);
  const { tasks } = await reading.reader.ask<TasksAgainAnswer>({
    name: "write_again",
    rules: promptFrom("reader"),
    shared: sharedFiles(reading),
    code: unitFiles(reading, view),
    ask: promptFrom("write-again", { tasks: fenced("tasks", lines.join("\n")) }),
    answer: TASKS_AGAIN,
    effort: "medium",
  });
  return tasks;
}
