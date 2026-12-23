/**
 * What can be seen about a folder from the files in it: the evidence for `left-out-by-place.ts`.
 */
import type { LeftOutReason } from "../types.ts";
import { folderOf, isProjectFile } from "./apps.ts";
import { languageOf } from "./languages.ts";
import { addTo } from "./lists.ts";

/** What is known about one folder, with everything below it. */
export interface FolderFacts {
  path: string;
  /** All files in it, also those already left out. */
  files: number;
  /** Files with code or a screen in them. */
  code: number;
  tests: number;
  documents: number;
  infrastructure: number;
  generated: number;
  /** The folder above it holds a project file, so this is a top folder of an app. */
  isTopFolder: boolean;
  /** Text of the project files directly above it. */
  projectFiles: string;
  /** Names of the project files directly above it. */
  projectFileNames: string[];
  /** It has a project file of its own, or an app somewhere inside. */
  isProject: boolean;
}

/** A sign in the text that a file is a test: the way common test tools are used. */
const TEST_TOOL =
  /\b(?:describe|it|test)\(\s*["'`]|@Test\b|\bunittest\b|\bpytest\b|\bPHPUnit\b|\bXCTest\b|\bRSpec\b|\[(?:Fact|Theory|Test|TestMethod)\b|\btesting\.[TB]\b|\bExUnit\b|#\[(?:cfg\()?test\b|\bflutter_test\b|\bstoriesOf\b|\bMinitest\b|\bTestCase\b/;

/** Counts what lies in every folder whose name is among `names`, in one pass over all files. */
export function factsAboutFolders(
  names: { has(name: string): boolean },
  files: Map<string, string>,
  leftOut: { path: string; reason: LeftOutReason }[],
  manifests: Map<string, string>,
): Map<string, FolderFacts> {
  const projects = projectsByFolder(manifests);
  const foldersWithProject = foldersAbove(projects.keys());
  const folders = new Map<string, FolderFacts>();

  const count = (path: string, add: (folder: FolderFacts) => void) => {
    for (const folder of namedFoldersAbove(path, names)) {
      let facts = folders.get(folder);
      if (!facts) {
        facts = emptyFacts(folder, projects, foldersWithProject);
        folders.set(folder, facts);
      }
      facts.files++;
      add(facts);
    }
  };

  for (const { path, reason } of leftOut) {
    count(path, (folder) => {
      if (reason === "test") {
        folder.tests++;
        folder.code++;
      }
      if (reason === "documentation") folder.documents++;
      if (reason === "infrastructure") folder.infrastructure++;
      if (reason === "generated") folder.generated++;
    });
  }
  for (const [path, text] of files) {
    if (namedFoldersAbove(path, names).length === 0) continue;
    const isTest = TEST_TOOL.test(text);
    const isScript = text.startsWith("#!");
    const isCode = !isSettings(path);
    count(path, (folder) => {
      if (isCode) folder.code++;
      if (isTest) folder.tests++;
      if (isScript) folder.infrastructure++;
    });
  }
  return folders;
}

function emptyFacts(
  path: string,
  projects: Map<string, { name: string; text: string }[]>,
  foldersWithProject: Set<string>,
): FolderFacts {
  const above = projects.get(folderOf(path.slice(0, -1))) ?? [];
  return {
    path,
    files: 0,
    code: 0,
    tests: 0,
    documents: 0,
    infrastructure: 0,
    generated: 0,
    isTopFolder: above.length > 0,
    projectFiles: above.map((file) => file.text).join("\n"),
    projectFileNames: above.map((file) => file.name),
    isProject: foldersWithProject.has(path),
  };
}

function projectsByFolder(manifests: Map<string, string>): Map<string, { name: string; text: string }[]> {
  const projects = new Map<string, { name: string; text: string }[]>();
  for (const [path, text] of manifests) {
    if (!isProjectFile(path)) continue;
    const folder = folderOf(path);
    const file = { name: path.slice(folder.length), text };
    addTo(projects, folder, file);
  }
  return projects;
}

/** These folders and every folder around them. */
function foldersAbove(folders: Iterable<string>): Set<string> {
  const all = new Set<string>();
  for (let folder of folders) {
    while (folder !== "" && !all.has(folder)) {
      all.add(folder);
      folder = folderOf(folder.slice(0, -1));
    }
  }
  return all;
}

/** The folders above a file whose name is among `names`, outermost first. */
export function namedFoldersAbove(path: string, names: { has(name: string): boolean }): string[] {
  const found: string[] = [];
  let start = 0;
  for (let slash = path.indexOf("/"); slash >= 0; slash = path.indexOf("/", start)) {
    if (names.has(path.slice(start, slash).toLowerCase())) found.push(path.slice(0, slash + 1));
    start = slash + 1;
  }
  return found;
}

/** The screens and menus of an Android app are XML as well, but no settings. */
const ANDROID_SCREEN = /\/res\/(?:layout|menu|navigation|xml)[\w-]*\//;

export function isSettings(path: string): boolean {
  if (ANDROID_SCREEN.test(path)) return false;
  return languageOf(path)?.kind === "settings";
}
