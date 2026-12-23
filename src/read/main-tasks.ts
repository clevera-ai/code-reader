/**
 * The main tasks of the app: what customers come to each screen to do. The reader lists them before it writes anything else, and
 * they are remembered here until the end, each with the control that finishes it. A fact may only take the place of another
 * when it still tells its tasks to that control. Only what the code itself says can't be done is forgotten.
 */
import { randomBytes } from "node:crypto";
import type { Fact } from "../types.ts";
import type { WrittenTask } from "./answers.ts";
import type { Reading, ToldFact } from "./reading.ts";

/** Gives back the id under which the task is remembered. */
export function remember(
  reading: Reading,
  { does, control }: WrittenTask,
  unit: string,
  files: string[],
): string {
  const id = randomBytes(6).toString("hex");
  reading.tasks.set(id, { id, does, control, unit, files });
  return id;
}

/** The code says that no customer can do this. */
export function forgetTasksOf(reading: Reading, { tasks }: ToldFact): void {
  for (const id of tasks) reading.tasks.delete(id);
}

const plain = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Does one of the steps use this control? */
export function usesControl({ steps }: Fact, control: string): boolean {
  const wanted = plain(control);
  // A control without letters is an icon such as "+", and only its signs can be compared.
  if (wanted === "") return control.trim() !== "" && steps.some((step) => step.includes(control.trim()));
  return steps.some((step) => ` ${plain(step)} `.includes(` ${wanted} `));
}

/** May this text stand for the tasks of all these facts? Only when it goes to the end of each. */
export function tellsTasksOf(reading: Reading, text: Fact, facts: ToldFact[]): boolean {
  const controls = facts.flatMap(({ tasks }) => tasks.map((id) => reading.tasks.get(id)?.control ?? ""));
  return controls.every((control) => control === "" || usesControl(text, control));
}
