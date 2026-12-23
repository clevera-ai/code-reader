/**
 * The second model plans the reading from the repository's map: names and sizes of folders and files, never contents. It
 * says what the app is, which files every reader should see, and what holds nothing for customers. Its answer is only a
 * proposal: paths that don't exist are ignored, and without a plan simply everything is read.
 */
import { ModelError } from "../outbound/model-error.ts";
import type { Checker } from "../outbound/anthropic.ts";
import { mapOf } from "../select/map.ts";
import type { AppRules, KnownRules, ReadingPlan, RepositoryMap, Snapshot } from "../types.ts";
import { PLAN, type PlanAnswer } from "./answers.ts";
import { shorten } from "./fact-text.ts";
import { fenced, promptFrom } from "./prompt.ts";

const NONE: KnownRules = { rules: [], hashes: {} };
export const NO_RULES: AppRules = { access: NONE, sections: NONE, saving: NONE, existing: NONE };
export const NO_PLAN: ReadingPlan = { product: "", shared: [], skip: [], appRules: NO_RULES };

const MOST_ROUNDS = 3;
const MOST_FOLDERS_A_ROUND = 20;
const MOST_MAP_CHARACTERS = 300_000;
/** Shared files are sent with every question, so together they stay small. Larger ones are read like any other file. */
const MOST_SHARED_FILES = 12;
const MOST_TOKENS_A_SHARED_FILE = 8_000;
const MOST_SHARED_TOKENS = 25_000;

export async function planReading(checker: Checker, snapshot: Snapshot): Promise<ReadingPlan> {
  const maps = [mapOf(snapshot)];
  const seen = new Set([""]);
  let answer: PlanAnswer | null = null;
  for (let round = 1; round <= MOST_ROUNDS; round++) {
    try {
      answer = await checker.ask<PlanAnswer>({
        name: "plan",
        rules: promptFrom("planner"),
        ask: promptFrom("plan", { map: fenced("repository", mapText(maps)) }),
        answer: PLAN,
        effort: "medium",
      });
    } catch (error) {
      if (!(error instanceof ModelError)) throw error;
      // The answer of the round before still counts; without one, everything is read.
      break;
    }
    const inside = answer.look_inside.filter((folder) => !seen.has(folder)).slice(0, MOST_FOLDERS_A_ROUND);
    const further = inside.map((folder) => mapOf(snapshot, folder)).filter(({ files }) => files > 0);
    for (const folder of inside) seen.add(folder);
    if (further.length === 0 || mapText([...maps, ...further]).length > MOST_MAP_CHARACTERS) break;
    maps.push(...further);
  }
  return answer ? realPlan(answer, snapshot) : NO_PLAN;
}

function mapText(maps: RepositoryMap[]): string {
  return maps.map(oneMap).join("\n\n");
}

function oneMap(map: RepositoryMap): string {
  const lines = [`Folder ${map.folder || "(whole repository)"}: ${map.files} files, ${map.tokens} tokens`];
  if (map.folder === "") {
    const languages = map.languages.map(({ name, files }) => `${name} (${files})`);
    lines.push(`Languages, with files: ${languages.join(", ")}`);
  }
  if (map.apps.length > 0) lines.push("Apps and packages:");
  for (const app of map.apps) {
    lines.push(`- ${app.root || "(root)"} "${app.name}": ${app.files} files, ${app.tokens} tokens`);
  }
  if (map.oftenUsed.length > 0) lines.push("Files that most others use:");
  for (const file of map.oftenUsed) {
    lines.push(`- ${file.path}: used by ${file.usedBy}, ${file.tokens} tokens`);
  }
  lines.push("Folders:");
  for (const folder of map.folders) {
    const more = folder.more ? ", more inside" : "";
    lines.push(
      `- ${folder.path || "(root)"}: ${folder.files} files, ${folder.tokens} tokens${more}: ${folder.names.join(", ")}`,
    );
  }
  return lines.join("\n");
}

/** What of the answer fits this repository. */
function realPlan(answer: PlanAnswer, snapshot: Snapshot): ReadingPlan {
  const paths = [...snapshot.files.keys()];
  const shared: string[] = [];
  let tokens = 0;
  for (const path of new Set(answer.shared)) {
    const size = snapshot.files.get(path)?.tokens ?? Infinity;
    if (size > MOST_TOKENS_A_SHARED_FILE || tokens + size > MOST_SHARED_TOKENS) continue;
    if (shared.length === MOST_SHARED_FILES) break;
    shared.push(path);
    tokens += size;
  }
  const skip = answer.skip
    .map(({ path, reason }) => ({ path: path.replace(/^\.?\/|\/$/g, ""), reason: shorten(reason, 120) }))
    .filter(({ path }) => path !== "" && paths.some((file) => file === path || file.startsWith(`${path}/`)));
  // A plan that leaves nothing to read is a mistake, not a plan.
  const isLeft = paths.some((file) => !skip.some(({ path }) => file === path || file.startsWith(`${path}/`)));
  return { product: shorten(answer.product, 400), shared, skip: isLeft ? skip : [], appRules: NO_RULES };
}
