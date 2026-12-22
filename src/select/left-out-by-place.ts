/**
 * Files left out because of the folder they are in.
 *
 * A folder's name proves nothing: `docs` can be the manual or the document screen of an app, `tests` can be test code or the
 * exams of a school product. So each name here comes with the evidence it needs. Without evidence the files are read.
 */
import type { LeftOutReason } from "../types.ts";
import { folderOf } from "./apps.ts";
import { type FolderFacts, factsAboutFolders, isSettings, namedFoldersAbove } from "./folder-facts.ts";

interface FolderRule {
  names: string[];
  reason: LeftOutReason;
  because: string;
  evidence: (folder: FolderFacts) => boolean;
}

const RULES: FolderRule[] = [
  {
    names: [
      "test",
      "tests",
      "testing",
      "spec",
      "specs",
      "fixtures",
      "mocks",
      "stubs",
      "factories",
      "integration",
      "stories",
      "bench",
      "benchmarks",
    ],
    reason: "test",
    because: "a good part of the code in it uses a test tool, or it is a top folder with any test in it",
    evidence: (folder) =>
      folder.tests * 3 >= Math.max(folder.code, 1) || (folder.isTopFolder && folder.tests > 0),
  },
  {
    names: ["doc", "docs", "documentation", "wiki", "manual"],
    reason: "documentation",
    because: "it holds at least as many documents as code files",
    evidence: (folder) => folder.documents > 0 && folder.documents >= folder.code,
  },
  {
    names: ["example", "examples", "sample", "samples", "demo", "demos", "playground"],
    reason: "documentation",
    because: "it has a project file of its own, so the app does not include it",
    evidence: (folder) => folder.isTopFolder && folder.isProject,
  },
  {
    names: [
      "script",
      "scripts",
      "tools",
      "tooling",
      "build",
      "hack",
      "ci",
      "deploy",
      "deployment",
      "infra",
      "ops",
      "docker",
      "k8s",
      "helm",
    ],
    reason: "infrastructure",
    because:
      "a top folder that the project file runs commands from, or that holds mostly build and server files",
    evidence: (folder) =>
      folder.isTopFolder && (isRunFrom(folder) || folder.infrastructure * 2 >= Math.max(folder.files, 1)),
  },
  {
    names: ["vendor"],
    reason: "dependency",
    because: "it lies beside the project file of a package manager that puts other people's code there",
    evidence: (folder) =>
      folder.projectFileNames.some((name) => /^(?:composer\.json|go\.mod|Gemfile|Cargo\.toml)$/.test(name)),
  },
  {
    names: ["dist", "target", "obj", "coverage"],
    reason: "build output",
    because: "a top folder with the name build tools write to",
    evidence: (folder) => folder.isTopFolder,
  },
  {
    names: ["storage"],
    reason: "build output",
    because: "it lies beside Laravel's `artisan`, which keeps its working files there",
    evidence: (folder) => folder.projectFileNames.includes("artisan"),
  },
  {
    names: ["generated", "gen", "autogen"],
    reason: "generated",
    because: "most files in it say themselves that a tool wrote them",
    evidence: (folder) => folder.generated * 2 >= folder.files,
  },
];

const RULE_BY_NAME = new Map(RULES.flatMap((rule) => rule.names.map((name) => [name, rule] as const)));

/** More settings files than this side by side are a set of data, such as sample records or icon lists. */
const MOST_SETTINGS_IN_A_FOLDER = 40;

/** The project file runs something out of this folder, such as `"build": "node scripts/build.js"`. */
function isRunFrom(folder: FolderFacts): boolean {
  const name = folder.path.split("/").at(-2)!;
  return new RegExp(`["'\\s/=]${name}/[\\w./-]+`).test(folder.projectFiles);
}

/**
 * `files` are the texts still held; `leftOut` what was dropped before, which counts as evidence too. Returns the reason for
 * each file that goes now.
 */
export function leftOutByPlace(
  files: Map<string, string>,
  leftOut: { path: string; reason: LeftOutReason }[],
  manifests: Map<string, string>,
): Map<string, LeftOutReason> {
  const folders = factsAboutFolders(RULE_BY_NAME, files, leftOut, manifests);
  const verdicts = new Map<string, LeftOutReason | null>();
  for (const folder of folders.values()) verdicts.set(folder.path, verdictOn(folder));

  const result = new Map<string, LeftOutReason>();
  const settings = countSettings(files);
  for (const path of files.keys()) {
    const place = namedFoldersAbove(path, RULE_BY_NAME).find((folder) => verdicts.get(folder));
    if (place) result.set(path, verdicts.get(place)!);
    else if (isSettings(path) && settings.get(folderOf(path))! > MOST_SETTINGS_IN_A_FOLDER) {
      result.set(path, "data file");
    }
  }
  return result;
}

function verdictOn(folder: FolderFacts): LeftOutReason | null {
  const rule = RULE_BY_NAME.get(folder.path.split("/").at(-2)!.toLowerCase())!;
  return rule.evidence(folder) ? rule.reason : null;
}

function countSettings(files: Map<string, string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const path of files.keys()) {
    if (!isSettings(path)) continue;
    counts.set(folderOf(path), (counts.get(folderOf(path)) ?? 0) + 1);
  }
  return counts;
}
