/**
 * What the planner sees of a repository: names and sizes, never contents. A very large repository is shown folder by
 * folder: the planner asks again for the folders it wants to look into.
 */
import type { FolderSummary, RepositoryMap, Snapshot, SourceFile } from "../types.ts";
import { appFinder, appsOf, folderOf } from "./apps.ts";
import { countUsers, importsOf } from "./imports.ts";
import { languageOf, realPath } from "./languages.ts";
import { addTo } from "./lists.ts";

/** Together about 15,000 tokens for the planner. */
const MOST_FOLDERS = 600;
const MOST_NAMES_IN_A_FOLDER = 12;
const MOST_LANGUAGES = 20;
const MOST_APPS = 100;
const MOST_OFTEN_USED = 60;

/** Pass a folder marked `more` to look inside it. */
export function mapOf(snapshot: Snapshot, folder = ""): RepositoryMap {
  const start = folder === "" || folder.endsWith("/") ? folder : `${folder}/`;
  const files = [...snapshot.files.values()].filter((file) => file.path.startsWith(start));
  return {
    folder: start,
    files: files.length,
    tokens: sumTokens(files),
    languages: languagesIn(snapshot),
    apps: appsWithin(snapshot, files).slice(0, MOST_APPS),
    folders: foldersWithin(files, start),
    oftenUsed: oftenUsedWithin(snapshot, files),
  };
}

function sumTokens(files: SourceFile[]): number {
  return files.reduce((sum, file) => sum + file.tokens, 0);
}

/** Settings such as JSON are no programming language and are not listed. */
function languagesIn(snapshot: Snapshot): RepositoryMap["languages"] {
  const languages = new Map<string, { files: number; read: boolean }>();
  const count = (path: string, isRead: boolean) => {
    const language = languageOf(path);
    if (!language || language.kind === "settings" || realPath(path) !== path) return;
    const known = languages.get(language.name) ?? { files: 0, read: false };
    languages.set(language.name, { files: known.files + 1, read: known.read || isRead });
  };
  for (const path of snapshot.files.keys()) count(path, true);
  for (const { path, reason } of snapshot.leftOut) {
    if (reason !== "dependency" && reason !== "hidden file") count(path, false);
  }
  return [...languages]
    .map(([name, counts]) => ({ name, ...counts }))
    .sort((a, b) => b.files - a.files)
    .slice(0, MOST_LANGUAGES);
}

function appsWithin(snapshot: Snapshot, files: SourceFile[]): RepositoryMap["apps"] {
  const apps = appsOf(snapshot.manifests);
  const appOf = appFinder(apps);
  const names = new Map(apps.map((app) => [app.root, app.names[0] ?? ""]));
  const found = new Map<string, { root: string; name: string; files: number; tokens: number }>();
  for (const file of files) {
    const root = appOf(file.path);
    let app = found.get(root);
    if (!app) found.set(root, (app = { root, name: names.get(root)!, files: 0, tokens: 0 }));
    app.files++;
    app.tokens += file.tokens;
  }
  return [...found.values()].sort((a, b) => b.tokens - a.tokens);
}

/** Folders are opened level by level, the largest first, until the list is full. What stays closed is marked `more`. */
function foldersWithin(files: SourceFile[], start: string): FolderSummary[] {
  const all = new Map<string, FolderSummary>();
  const children = new Map<string, string[]>();
  const summaryOf = (path: string): FolderSummary => {
    let summary = all.get(path);
    if (summary) return summary;
    summary = { path, files: 0, tokens: 0, names: [], more: false };
    all.set(path, summary);
    if (path !== start) {
      const parent = folderOf(path.slice(0, -1));
      summaryOf(parent);
      addTo(children, parent, path);
    }
    return summary;
  };
  for (const file of files) {
    const folder = folderOf(file.path);
    const own = summaryOf(folder);
    if (own.names.length < MOST_NAMES_IN_A_FOLDER) own.names.push(file.path.slice(folder.length));
    for (let above = folder; ; above = folderOf(above.slice(0, -1))) {
      const summary = summaryOf(above);
      summary.files++;
      summary.tokens += file.tokens;
      if (above === start) break;
    }
  }
  if (!all.has(start)) return [];

  const shown = [all.get(start)!];
  let closed = [all.get(start)!];
  while (closed.length > 0) {
    closed.sort((a, b) => b.tokens - a.tokens);
    const next: FolderSummary[] = [];
    for (const folder of closed) {
      const inside = (children.get(folder.path) ?? []).map((path) => all.get(path)!);
      folder.more = inside.length > 0 && shown.length + inside.length > MOST_FOLDERS;
      if (folder.more) continue;
      shown.push(...inside);
      next.push(...inside);
    }
    closed = next;
  }
  return shown.sort((a, b) => (a.path < b.path ? -1 : 1));
}

function oftenUsedWithin(snapshot: Snapshot, files: SourceFile[]): RepositoryMap["oftenUsed"] {
  const users = countUsers(importsOf(snapshot));
  return files
    .map((file) => ({ path: file.path, usedBy: users.get(file.path) ?? 0, tokens: file.tokens }))
    .filter((file) => file.usedBy > 1)
    .sort((a, b) => b.usedBy - a.usedBy)
    .slice(0, MOST_OFTEN_USED);
}
