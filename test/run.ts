/**
 * All checks without a network or an AI: `npm test`, or some of them by name: `npm test -- proof updates`. Each file proves
 * one of the promises in the README.
 */
import { checkArchive } from "./archive.ts";
import { checkConnections } from "./connections.ts";
import { finish } from "./expect.ts";
import { checkLargeFiles } from "./large-files.ts";
import { checkOthers } from "./others.ts";
import { checkProof } from "./proof.ts";
import { checkSettings } from "./settings.ts";
import { checkSafety } from "./safety.ts";
import { checkSeal } from "./seal.ts";
import { checkSecrets } from "./secrets.ts";
import { checkSelection } from "./selection.ts";
import { checkTasks } from "./tasks.ts";
import { checkUnits } from "./units.ts";
import { checkUpdates } from "./updates.ts";
import { checkWording } from "./wording.ts";

const CHECKS: Record<string, () => void | Promise<void>> = {
  connections: checkConnections,
  archive: checkArchive,
  selection: checkSelection,
  wording: checkWording,
  units: checkUnits,
  updates: checkUpdates,
  largeFiles: checkLargeFiles,
  proof: checkProof,
  settings: checkSettings,
  others: checkOthers,
  tasks: checkTasks,
  secrets: checkSecrets,
  safety: checkSafety,
  seal: checkSeal,
};

const wanted = process.argv.slice(2);
const unknown = wanted.filter((name) => !(name in CHECKS));
if (unknown.length > 0) throw new Error(`No checks named ${unknown.join(", ")}`);
for (const [name, check] of Object.entries(CHECKS)) {
  if (wanted.length === 0 || wanted.includes(name)) await check();
}
finish();
