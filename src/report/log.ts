/** What a person sees in the run: a line now and then in the log, and the summary at the end. Never a line of source code. */
import { appendFileSync } from "node:fs";
import type { Stage } from "../outbound/clevera.ts";

const STAGES: Record<Stage, string> = {
  fetching: "Getting the code",
  choosing: "Choosing what to read",
  reading: "Reading",
  checking: "Checking the facts",
};

export function say(text: string): void {
  console.log(text);
}

/** Shown at the top of the run's page on GitHub. */
export function summarize(markdown: string): void {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
}

/** A yellow note on the run's page. */
export function warn(text: string): void {
  say(`::warning title=Clevera::${text}`);
}

/** A red note on the run's page. */
export function sayError(code: string, text: string): void {
  say(`::error title=Clevera (${code})::${text}`);
}

/** Says how far the run is, in steps of ten percent. */
export class ProgressLine {
  stage: Stage = "fetching";
  done = 0;
  total = 0;
  #shown = "";

  set(stage: Stage, done: number, total: number): void {
    Object.assign(this, { stage, done, total });
    const percent = total > 0 ? `: ${Math.floor((done / total) * 10) * 10}%` : "";
    const line = STAGES[stage] + percent;
    if (line === this.#shown) return;
    this.#shown = line;
    say(line);
  }
}
