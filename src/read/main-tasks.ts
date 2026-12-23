/**
 * The main tasks of the app: what customers come to each screen to do. The reader lists them before it writes anything else, and
 * they are remembered here until the end, each with the control that finishes it. A fact may only take the place of another
 * when it still tells its tasks to that control. One that gets lost all the same is written once more (`lost-tasks.ts`).
 */
import { randomBytes } from "node:crypto";
import type { Fact } from "../types.ts";
import type { WrittenTask } from "./answers.ts";
import type { Reading, ToldFact } from "./reading.ts";

/** Gives back the id under which the task is remembered. */
export function remember(
  reading: Reading,
  { does, controls }: WrittenTask,
  unit: string,
  files: string[],
): string {
  const id = randomBytes(6).toString("hex");
  reading.tasks.set(id, {
    id,
    does,
    controls: controls.filter((control) => control.trim() !== ""),
    unit,
    files,
  });
  return id;
}

const plain = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Does one of the steps use one of these controls? */
export const usesControl = (fact: Fact, controls: string[]): boolean =>
  controls.some((control) => usesOne(fact, control));

function usesOne({ steps }: Fact, control: string): boolean {
  const wanted = plain(control);
  // A control without letters is an icon such as "+", and only its signs can be compared.
  if (wanted === "") return control.trim() !== "" && steps.some((step) => step.includes(control.trim()));
  return steps.some((step) => ` ${plain(step)} `.includes(` ${wanted} `));
}

/** May this text stand for the tasks of all these facts? Only when it goes to the end of each. */
export function tellsTasksOf(reading: Reading, text: Fact, facts: ToldFact[]): boolean {
  const tasks = facts.flatMap((told) => told.tasks.flatMap((id) => reading.tasks.get(id) ?? []));
  return tasks.every(({ controls }) => controls.length === 0 || usesControl(text, controls));
}
