/**
 * Parts of screens that nothing uses. A product that dropped a feature often keeps its forms and windows in the code, and a
 * reader of such a file would describe a screen that no customer can open.
 *
 * A part counts as unused only when its name stands nowhere else, not even in a text or a comment. That finds fewer of them than
 * following imports would, but frameworks that load parts by their name can't be mistaken for not using them.
 *
 * Older apps and most plugins for WordPress keep their screens in plain `.js` files. No framework finds those by their name, so
 * there a file is used when somebody writes its path.
 */
import { posix } from "node:path";
import type { LeftOutReason } from "../types.ts";
import { appFinder, appsOf } from "./apps.ts";
import { addTo, groupBy } from "./lists.ts";

const PART = /\.(?:tsx|jsx|vue|svelte)$/;
const PLAIN_SCRIPT = /\.[cm]?js$/i;
/** Elements of a page, written in a script. */
const LINE_WITH_ELEMENT = /^\s*(?:return\s*\(?\s*)?<(?:[A-Z][\w.]*|[a-z]+\s+className=)/m;
/** What an app or a page is started with exports nothing. */
const HAS_EXPORT = /^\s*export\s|\bmodule\.exports\b/m;
/** They make pages out of the files in some folders, of plain ones too. */
const MAKES_PAGES_OF_FILES =
  /"(?:next|nuxt|gatsby|astro|expo-router|umi|blitz|redwood|@(?:remix-run|react-router|docusaurus|redwoodjs)\/[\w-]+)"\s*:/;
/** In these folders the framework finds files by their place, unless they lie in a folder for parts. */
const FOUND_BY_PLACE =
  /(?:^|\/)(?:app|pages?|routes?|screens?|views?|layouts?)\/(?!(?:[^/]+\/)*components?\/)/i;
/** What starts an app is used by the browser or the phone. */
const STARTS_AN_APP =
  /\b(?:createRoot|hydrateRoot|createApp|createInertiaApp|registerRootComponent|ReactDOM)\b/;
/** `import.meta.glob("./widgets/*.vue")`, `require.context("./cards")`, `` import(`./icons/${name}.tsx`) `` */
const LOADS_A_FOLDER =
  /(?:import\.meta\.glob\w*|require\.context)\s*(?:<[^<>\n]{0,80}>)?\(\s*([^)]{1,400})\)|\bimport\(\s*`([^`\n]{1,200}\$\{[^`\n]{0,200})`/g;
const EXPORTED =
  /\bexport\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let)\s+(\w+)|\bexport\s+default\s+(?:\w+\()*(\w+)|\bexport\s*\{([^}]{1,2000})\}/g;
/** What an index file only passes on under the same name. Under another name, whoever uses it writes that one. */
const INDEX = /(?:^|\/)index\.[cm]?[jt]s$/;
const PASSED_ON = /\bexport\s+(?:type\s+)?(?:\*|\{(?:(?!\bas\b)[^}]){0,20000}\})\s*from\s*["'][^"'\n]+["']/g;
const WORD = /[A-Za-z][\w-]*/g;
/** With more than this share unused, the app loads its parts in a way we don't see, and all of them are read. */
const MOST_UNUSED = 0.25;

export const isPlainScreen = (path: string, text: string): boolean =>
  PLAIN_SCRIPT.test(path) && LINE_WITH_ELEMENT.test(text);

export function unusedParts(
  files: Map<string, string>,
  manifests: Map<string, string>,
): Map<string, LeftOutReason> {
  const loaded = foldersLoaded(files);
  const unused = partsNobodyNames(files, manifests, loaded);
  for (const path of screensNobodyImports(files, manifests, loaded)) unused.set(path, "not used");
  return unused;
}

function partsNobodyNames(
  files: Map<string, string>,
  manifests: Map<string, string>,
  loaded: Set<string>,
): Map<string, LeftOutReason> {
  const namesOf = new Map<string, string[]>();
  for (const [path, text] of files) {
    if (!PART.test(path) || FOUND_BY_PLACE.test(path) || STARTS_AN_APP.test(text)) continue;
    if (path.split("/").some((folder) => loaded.has(folder))) continue;
    const names = namesIn(path, text);
    if (names.length > 0) namesOf.set(path, names);
  }
  const appOf = appFinder(appsOf(manifests));
  const usedBy = whoNames(new Set([...namesOf.values()].flat()), files, manifests, appOf);

  // What only an unused part uses is unused as well, so this is repeated until nothing new is found.
  const unused = new Map<string, LeftOutReason>();
  for (let before = -1; before !== unused.size;) {
    before = unused.size;
    for (const [path, names] of namesOf) {
      const isUsed = names.some((name) =>
        (usedBy.get(name) ?? []).some((user) => user !== path && !unused.has(user)),
      );
      if (!isUsed) unused.set(path, "not used");
    }
  }
  for (const parts of groupBy(namesOf.keys(), appOf).values()) {
    const share = parts.filter((path) => unused.has(path)).length / parts.length;
    if (share > MOST_UNUSED) for (const path of parts) unused.delete(path);
  }
  return unused;
}

function screensNobodyImports(
  files: Map<string, string>,
  manifests: Map<string, string>,
  loaded: Set<string>,
): string[] {
  const appOf = appFinder(appsOf(manifests));
  const screens = [...files].filter(
    ([path, text]) =>
      isPlainScreen(path, text) &&
      HAS_EXPORT.test(text) &&
      !STARTS_AN_APP.test(text) &&
      !path.split("/").some((folder) => loaded.has(folder)) &&
      !MAKES_PAGES_OF_FILES.test(manifests.get(`${appOf(path)}package.json`) ?? ""),
  );
  const usedBy = new Map<string, Set<string>>();
  for (const [user, text] of [...files, ...manifests]) {
    for (const [, written] of text.matchAll(PATH_WRITTEN)) {
      // `"./index"` and `".."` mean the folder that the file is in.
      const name = lastOfPath(written.startsWith(".") ? posix.join(posix.dirname(user), written) : written);
      const users = usedBy.get(name);
      if (users) users.add(user);
      else usedBy.set(name, new Set([user]));
    }
  }
  // What only an unused screen imports is unused as well.
  const unused = new Set<string>();
  for (let before = -1; before !== unused.size;) {
    before = unused.size;
    for (const [path] of screens) {
      const users = [...(usedBy.get(lastOfPath(path)) ?? [])];
      if (!users.some((user) => user !== path && !unused.has(user))) unused.add(path);
    }
  }
  return unused.size > screens.length * MOST_UNUSED ? [] : [...unused];
}

/** `"../components/list-group"`, `'./form.js'`, `"build/admin.js"`: what a path in quotes ends with. */
const PATH_WRITTEN = /["'`](\.{1,2}|[^"'`\s]*\/[^"'`\s]*|[\w.-]+\.[cm]?js)["'`]/g;

/** `cards/list-group/index.js` and `../list-group` are both "list-group". */
function lastOfPath(path: string): string {
  const parts = path.replace(/\.[cm]?js$/i, "").split("/");
  if (parts.at(-1) === "index" && parts.length > 1) parts.pop();
  return parts.at(-1)!.toLowerCase();
}

/** `EmailInviteForm`, `email-invite-form` and `emailInviteForm` are the same part. */
const plain = (name: string): string => name.replace(/[-_]/g, "").toLowerCase();

function namesIn(path: string, text: string): string[] {
  const names = new Set<string>();
  const folders = path.replace(/\.[^/]*$/, "").split("/");
  if (folders.at(-1) === "index") folders.pop();
  // Nuxt calls `components/base/Button.vue` BaseButton.
  for (let from = folders.length - 1; from >= Math.max(0, folders.length - 4); from--)
    names.add(plain(folders.slice(from).join("")));
  for (const [, declared, byDefault, list] of text.matchAll(EXPORTED)) {
    for (const name of [declared, byDefault, ...(list?.split(",").map(lastWord) ?? [])])
      if (name && name !== "default") names.add(plain(name));
  }
  return [...names].filter((name) => name !== "");
}

const lastWord = (text: string): string => text.trim().split(/\s+/).at(-1)!;

/** Which files have each of these names in them. */
function whoNames(
  names: Set<string>,
  files: Map<string, string>,
  manifests: Map<string, string>,
  appOf: (path: string) => string,
): Map<string, string[]> {
  // What a package passes on is there for whoever installs it, also when it is only published by other means.
  const isPackage = (path: string) =>
    /"(?:exports|main|module|types|files|publishConfig)"\s*:/.test(
      manifests.get(`${appOf(path)}package.json`) ?? "",
    );
  const users = new Map<string, string[]>();
  for (const [path, text] of files) {
    const own = INDEX.test(path) && !isPackage(path) ? text.replace(PASSED_ON, "") : text;
    for (const word of new Set(own.match(WORD) ?? [])) {
      const name = plain(word);
      if (names.has(name)) addTo(users, name, path);
    }
  }
  return users;
}

function foldersLoaded(files: Map<string, string>): Set<string> {
  const folders = new Set<string>();
  for (const text of files.values()) {
    for (const [, pattern, template] of text.matchAll(LOADS_A_FOLDER)) {
      const inPath = (pattern ?? template)!.match(/[\w-]+(?=\/)/g) ?? [];
      const last = inPath.at(-1);
      if (last) folders.add(last);
    }
  }
  return folders;
}
