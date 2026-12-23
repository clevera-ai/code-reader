/**
 * Follows imports that name a module: Python, Go, Dart, Rust and C.
 */
import { posix } from "node:path";
import type { Snapshot, SourceFile } from "../types.ts";
import { appFinder, appsOf, folderOf, rootsByName, type App } from "./apps.ts";

type Finder = (file: SourceFile) => string[];

export function modulePathFinder(snapshot: Snapshot): Finder {
  const apps = appsOf(snapshot.manifests);
  const finders: Record<string, Finder> = {
    Python: pythonFinder(snapshot),
    Go: goFinder(snapshot, apps),
    Dart: dartFinder(snapshot, apps),
    Rust: rustFinder(snapshot, apps),
    "C and C++": includeFinder(snapshot),
    "Objective-C": includeFinder(snapshot),
  };
  return (file) => finders[file.language ?? ""]?.(file) ?? [];
}

/** `from .limits import MAX_SEATS`, `from shop.team import views`, `import shop.team.views` */
const PYTHON_IMPORT =
  /^[ \t]{0,40}(?:from[ \t]+(\.{0,5})([\w.]*)[ \t]+import[ \t]+\(?([\w \t,*]{1,500})|import[ \t]+([\w.]+))/gm;

function pythonFinder({ files }: Snapshot): Finder {
  const moduleAt = (path: string) =>
    [`${path}.py`, `${path}/__init__.py`].find((candidate) => files.has(candidate));

  return (file) => {
    const found: string[] = [];
    for (const match of file.text.matchAll(PYTHON_IMPORT)) {
      const [, dots = "", from = "", names = "", whole = ""] = match;
      const module = (whole || from).replaceAll(".", "/");
      // Each dot after the first goes one folder up. Without dots the module can start in any folder above.
      let folder = folderOf(file.path);
      for (let level = 1; level < dots.length; level++) folder = folderOf(folder.slice(0, -1));
      while (true) {
        const base = posix.join(folder, module);
        const parts = names.split(",").map((name) => moduleAt(posix.join(base, name.trim().split(" ")[0]!)));
        const hits = [...parts, moduleAt(base)].filter((path) => path !== undefined);
        found.push(...hits);
        if (hits.length > 0 || dots !== "" || folder === "") break;
        folder = folderOf(folder.slice(0, -1));
      }
    }
    return found;
  };
}

const GO_IMPORT = /^\s{0,8}(?:import\s+)?(?:([\w.]+)\s+)?"([^"\n]+)"\s*$/gm;
const GO_DECLARATION = /^(?:func|type|var|const|\t)\s*([A-Z]\w*)/gm;

/** A Go package is a folder. Only the files that declare what is used are taken from it. */
function goFinder({ files }: Snapshot, apps: App[]): Finder {
  const modules = [...rootsByName(apps)];
  const declaredIn = new Map<string, Map<string, string>>();
  for (const file of files.values()) {
    if (file.language !== "Go") continue;
    const folder = folderOf(file.path);
    let declared = declaredIn.get(folder);
    if (!declared) declaredIn.set(folder, (declared = new Map()));
    for (const match of file.text.matchAll(GO_DECLARATION)) declared.set(match[1]!, file.path);
  }

  return (file) => {
    const found: string[] = [];
    const packages = new Map<string, Map<string, string>>();
    for (const [, alias, path] of file.text.matchAll(GO_IMPORT)) {
      const module = modules.find(([name]) => path!.startsWith(`${name}/`));
      const declared = module && declaredIn.get(`${module[1]}${path!.slice(module[0].length + 1)}/`);
      if (declared) packages.set(alias ?? path!.slice(path!.lastIndexOf("/") + 1), declared);
    }
    if (packages.size === 0) return found;
    for (const match of file.text.matchAll(/\b(\w+)\.([A-Z]\w*)/g)) {
      const path = packages.get(match[1]!)?.get(match[2]!);
      if (path) found.push(path);
    }
    return found;
  };
}

/** `import 'package:shop/team/limits.dart'`, `import '../limits.dart'`, `part 'limits.g.dart'` */
function dartFinder({ files }: Snapshot, apps: App[]): Finder {
  const roots = rootsByName(apps);
  return (file) => {
    const found: string[] = [];
    for (const match of file.text.matchAll(/^(?:import|export|part)\s+['"]([^'"\n]+)['"]/gm)) {
      const inPackage = /^package:(\w+)\/(.+)$/.exec(match[1]!);
      const root = inPackage && roots.get(inPackage[1]!);
      if (inPackage && root === undefined) continue;
      const path = inPackage ? `${root}lib/${inPackage[2]}` : posix.join(posix.dirname(file.path), match[1]!);
      if (files.has(path)) found.push(path);
    }
    return found;
  };
}

/** `use crate::team::limits::MAX_SEATS;`, `mod limits;` */
function rustFinder({ files }: Snapshot, apps: App[]): Finder {
  const appOf = appFinder(apps);
  const moduleAt = (path: string) =>
    [`${path}.rs`, `${path}/mod.rs`].find((candidate) => files.has(candidate));
  return (file) => {
    const found: string[] = [];
    for (const match of file.text.matchAll(/\b(?:crate|super)::((?:\w+::){0,8}\w+)/g)) {
      const parts = match[1]!.split("::");
      const start = match[0].startsWith("crate") ? `${appOf(file.path)}src/` : folderOf(file.path);
      // The last names are things inside a module, so the longest path that is a file wins.
      while (parts.length > 0 && !moduleAt(start + parts.join("/"))) parts.pop();
      if (parts.length > 0) found.push(moduleAt(start + parts.join("/"))!);
    }
    for (const match of file.text.matchAll(/^\s{0,8}(?:pub\s+)?mod\s+(\w+);/gm)) {
      const path = moduleAt(folderOf(file.path) + match[1]!);
      if (path) found.push(path);
    }
    return found;
  };
}

/** `#include "limits.h"`, and the code that belongs to that header. */
function includeFinder({ files }: Snapshot): Finder {
  return (file) => {
    const found: string[] = [];
    for (const match of file.text.matchAll(/^\s{0,8}#\s{0,4}(?:include|import)\s+"([^"\n]+)"/gm)) {
      const header = posix.join(posix.dirname(file.path), match[1]!);
      const base = header.replace(/\.\w+$/, "");
      for (const path of [header, `${base}.c`, `${base}.cc`, `${base}.cpp`, `${base}.m`, `${base}.mm`]) {
        if (files.has(path)) found.push(path);
      }
    }
    return found;
  };
}
