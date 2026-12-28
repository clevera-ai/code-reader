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

/** A step may say a control in its own order: "Send GET or POST to /pages" uses "GET /pages". */
const SHARE_OF_WORDS = 2 / 3;

/** Does one of the steps use one of these controls? */
export const usesControl = (fact: Fact, controls: string[]): boolean =>
  controls.some((control) => usesOne(fact, control));

function usesOne({ steps }: Fact, control: string): boolean {
  const words = [...new Set(plain(control).split(" "))].filter((word) => word !== "");
  // A control without letters is an icon such as "+", and only its signs can be compared.
  if (words.length === 0) return control.trim() !== "" && steps.some((step) => step.includes(control.trim()));
  return steps.some((step) => {
    const said = new Set(plain(step).split(" "));
    return words.filter((word) => said.has(word)).length >= words.length * SHARE_OF_WORDS;
  });
}

/** May this text stand for the tasks of all these facts? Only when it goes to the end of each, and says where each is done. */
export function tellsTasksOf(reading: Reading, text: Fact, facts: ToldFact[]): boolean {
  return facts.every((told) => {
    const tasks = told.tasks.flatMap((id) => reading.tasks.get(id) ?? []);
    if (tasks.length === 0) return true;
    return (
      namesPlaceOf(text, told.fact) &&
      tasks.every(({ controls }) => controls.length === 0 || usesControl(text, controls))
    );
  });
}

/**
 * Many parts of an app share a button: "Remove" is there for coupons and for discounts, often in the same file. A text about the
 * one doesn't tell a customer how to do the other, so it has to name the part that the other is in.
 */
function namesPlaceOf(text: Fact, { area, screen }: Fact): boolean {
  const said = new Set(plain([text.area, text.screen, text.statement, ...text.steps].join(" ")).split(" "));
  const places = [area, screen].map(plain).filter((place) => place !== "");
  return places.length === 0 || places.some((place) => place.split(" ").every((word) => said.has(word)));
}
