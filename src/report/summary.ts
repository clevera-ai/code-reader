/** The words at the end of a run: what was read, what was not and why, and what went wrong. */
import type { StopReason } from "../errors.ts";
import type { StopCause } from "../run-limits.ts";
import type { ReadingPlan, Result } from "../types.ts";

const STOPPED: Record<StopCause, string> = {
  time: "The run's time was up.",
  cap: "The spending limit for one run was reached.",
  provider: "The AI provider stopped answering or refused the key.",
};

export const ERRORS: Record<StopReason | "internal", string> = {
  bad_input:
    "GitHub did not say which repository and commit to read. Start the run from the file Clevera made.",
  fetch_refused:
    "GitHub did not hand over the code. Check that the workflow file has `contents: read` under `permissions`, then run it again.",
  too_large: "This repository is larger than the reader accepts.",
  nothing_to_read: "No product code that the reader can read was found in this repository.",
  cap_reached: "The spending limit for one run was reached before anything could be read.",
  model_unavailable:
    "The AI provider did not answer or refused the key. Run the workflow again later. With your own key, check that it works and has credit.",
  internal:
    "Something went wrong in the reader. Run the workflow again; if it repeats, write to support@clevera.ai.",
};

const count = (number: number, one: string, many = `${one}s`): string =>
  `${number} ${number === 1 ? one : many}`;

export function resultText(result: Result, cause: StopCause | null): string[] {
  const { receipt, changes, absent, held } = result;
  const fresh = changes.filter(({ change }) => change === "new").length;
  const found =
    result.kind === "first" && changes.length === fresh
      ? `${count(fresh, "fact")} from ${count(receipt.files_read, "file")}.`
      : `${count(fresh, "new fact")}, ${count(changes.length - fresh, "changed fact")}, ${absent.length} no longer in the app.`;
  const lines = [
    `${receipt.resumed ? "Continued an earlier run. " : ""}${found}`,
    `${count(receipt.secrets_hidden, "secret")} hidden from OpenAI. ${count(receipt.facts_held + held.length, "fact")} held back by the safety check.`,
  ];
  if (cause) lines.push(STOPPED[cause]);
  if (receipt.not_read > 0) {
    lines.push(
      `${count(receipt.not_read, "part")} of ${receipt.units_total} not read yet. Run the workflow again to continue; the next merge continues too.`,
    );
  }
  if (receipt.facts_unchecked > 0) {
    lines.push(
      `${count(receipt.facts_unchecked, "fact")} could not be checked by the second model. The next run checks them.`,
    );
  }
  if (!receipt.complete && receipt.not_read === 0 && receipt.facts_unchecked === 0) {
    lines.push("Some changes could not be settled yet. The next run looks at them again.");
  }
  return lines;
}

/** The run goes on without them: `names` as they are in the workflow file. */
export const missingText = (names: string[]): string =>
  `Nothing could be looked up in ${names.map((name) => name.replace(/[^\w./@-]/g, "")).join(", ")}. Check the name under look-up-in and that the token in look-up-token may still read its contents; up to three repositories are searched. The facts were written without it.`;

/** What the plan left out, for the people whose code it is. This stays in their GitHub run. */
export function skippedText(plan: ReadingPlan): string {
  if (plan.skip.length === 0) return "";
  const rows = plan.skip.map(({ path, reason }) => `- \`${path}\`: ${plainText(reason)}`);
  return `<details><summary>Left out by the plan</summary>\n\n${rows.join("\n")}\n\n</details>`;
}

/** A model wrote this, so it may not bring its own formatting or links. */
const plainText = (text: string): string => text.replace(/[<>`[\]()*_|\\]/g, " ");

export function previewText(
  files: string[],
  total: number,
  leftOut: Map<string, number>,
  secrets: number,
): string {
  const reasons = [...leftOut].toSorted((one, two) => two[1] - one[1]);
  return [
    "### What Clevera would read\n",
    `${files.length} of ${total} files. ${count(secrets, "secret")} would be hidden. A real run also leaves out what its plan finds to be of no use to customers. Nothing was sent anywhere.\n`,
    `| Left out | Files |\n|---|---|\n${reasons.map(([reason, number]) => `| ${reason} | ${number} |`).join("\n")}\n`,
    `<details><summary>Files that would be read</summary>\n\n${fileList(files)}\n\n</details>`,
  ].join("\n");
}

/** GitHub shows a summary of up to 1 MB. */
function fileList(files: string[]): string {
  const lines: string[] = [];
  let characters = 0;
  for (const file of files) {
    characters += file.length + 5;
    if (characters > 800_000)
      return `${lines.join("\n")}\n- and ${files.length - lines.length} more; the run's log has all of them`;
    lines.push(`- \`${file}\``);
  }
  return lines.join("\n");
}
