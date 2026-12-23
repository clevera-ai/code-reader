/**
 * Follows imports in JavaScript, TypeScript, Vue, Svelte and Astro: relative paths, short names from `tsconfig.json` such as
 * `@/lib/limits`, and packages of the same repository.
 */
import { posix } from "node:path";
import type { Snapshot, SourceFile } from "../types.ts";
import { appFinder, appsOf, folderOf, rootsByName } from "./apps.ts";

const LANGUAGES = new Set(["JavaScript", "TypeScript", "Vue", "Svelte", "Astro", "Marko"]);

/** `from "…"`, `import "…"`, `import("…")`, `require("…")` */
const IMPORT = /(?:\bfrom\s{0,5}|\bimport\s{0,5}\(?\s{0,5}|\brequire\(\s{0,5})["'`]([^"'`\n]{1,300})["'`]/g;

/** An import leaves out the ending, or the name of the main file of a folder. */
const ENDINGS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".vue", ".svelte", ".astro"].concat(
  ["ts", "tsx", "js", "jsx", "mjs", "vue"].map((extension) => `/index.${extension}`),
);

/** Folders that short names such as `@/` stand for, when no settings file says so. */
const USUAL_ROOTS = ["src/", "", "app/", "resources/js/", "client/", "frontend/"];

interface ShortName {
  /** `@/` for `@/*`. */
  beginning: string;
  isWhole: boolean;
  targets: string[];
}

export function scriptImportFinder(snapshot: Snapshot): (file: SourceFile) => string[] {
  const { files, manifests } = snapshot;
  const apps = appsOf(manifests);
  const appOf = appFinder(apps);
  const packages = rootsByName(apps);
  const shortNames = new Map<string, ShortName[]>();

  const existing = (path: string): string | null => {
    const clean = posix.normalize(path);
    // TypeScript files are often imported under the name they get when built.
    const withoutBuiltEnding = clean.replace(/\.[cm]?jsx?$/, "");
    for (const base of clean === withoutBuiltEnding ? [clean] : [clean, withoutBuiltEnding]) {
      const ending = ENDINGS.find((candidate) => files.has(base + candidate));
      if (ending !== undefined) return base + ending;
    }
    return null;
  };

  /** The names in the closest settings file above; found once per folder. */
  const shortNamesFor = (folder: string): ShortName[] => {
    const known = shortNames.get(folder);
    if (known) return known;
    const own = readShortNames(folder, manifests);
    const names = own.length > 0 || folder === "" ? own : shortNamesFor(folderOf(folder.slice(0, -1)));
    shortNames.set(folder, names);
    return names;
  };

  const resolve = (name: string, from: string): string | null => {
    if (name.startsWith(".")) return existing(posix.join(posix.dirname(from), name));
    for (const short of shortNamesFor(folderOf(from))) {
      if (short.isWhole ? name !== short.beginning : !name.startsWith(short.beginning)) continue;
      const rest = name.slice(short.beginning.length);
      const found = firstFound(short.targets, (target) => existing(target.replace("*", rest)));
      if (found) return found;
    }
    const inPackage = resolveInPackage(name, packages, existing);
    if (inPackage) return inPackage;
    const app = appOf(from);
    const path = name.replace(/^[@~#$]\//, "").replace(/^\$lib\//, "lib/");
    if (path === name && !name.includes("/")) return null;
    return firstFound(USUAL_ROOTS, (root) => existing(app + root + path));
  };

  return (file) => {
    if (!LANGUAGES.has(file.language ?? "")) return [];
    const found: string[] = [];
    for (const match of file.text.matchAll(IMPORT)) {
      const path = resolve(match[1]!, file.path);
      if (path) found.push(path);
    }
    return found;
  };
}

function firstFound<Item>(items: Item[], find: (item: Item) => string | null): string | null {
  for (const item of items) {
    const found = find(item);
    if (found) return found;
  }
  return null;
}

/** `@acme/ui/button` is `button` in the folder of the package `@acme/ui`. */
function resolveInPackage(
  name: string,
  packages: Map<string, string>,
  existing: (path: string) => string | null,
): string | null {
  const parts = name.split("/");
  const packageName = parts.slice(0, name.startsWith("@") ? 2 : 1).join("/");
  const root = packages.get(packageName);
  if (root === undefined) return null;
  const inside = parts.slice(packageName.split("/").length).join("/") || "index";
  return firstFound([`${root}${inside}`, `${root}src/${inside}`, `${root}lib/${inside}`], existing);
}

/** `"paths": { "@/*": ["./src/*"] }`. These files may hold comments, so they are searched instead of parsed as JSON. */
function readShortNames(folder: string, manifests: Map<string, string>): ShortName[] {
  const names: ShortName[] = [];
  for (const settings of ["tsconfig.json", "jsconfig.json", "tsconfig.app.json", "tsconfig.base.json"]) {
    const text = manifests.get(folder + settings);
    if (!text) continue;
    const baseFolder = /"baseUrl"\s*:\s*"([^"]+)"/.exec(text)?.[1] ?? ".";
    const start = text.indexOf('"paths"');
    if (start < 0) continue;
    const paths = text.slice(start + '"paths"'.length, text.indexOf("}", start));
    for (const entry of paths.matchAll(/"([^"]+)"\s*:\s*\[([^\]]*)\]/g)) {
      const targets = [...entry[2]!.matchAll(/"([^"]+)"/g)].map((target) =>
        posix.normalize(folder + posix.join(baseFolder, target[1]!)),
      );
      const isWhole = !entry[1]!.endsWith("*");
      names.push({ beginning: entry[1]!.replace(/\*$/, ""), isWhole, targets });
    }
  }
  return names;
}
