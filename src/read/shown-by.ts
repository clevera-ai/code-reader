/**
 * Where a component is put on the screen. A control may stand in its own file without any condition, while the page around it
 * shows that whole file only in table view, or only where the browser supports it.
 */
import type { Snapshot, SourceFile } from "../types.ts";

/** Files that lay out a screen, where a condition stands around what it hides. */
const SCREEN_FILE = /\.(?:vue|svelte|astro|tsx|jsx|html|erb|haml|twig|hbs|ejs|cshtml|razor|blade\.php)$/i;
/** `<UserCard`, `<user-card`, `<app-user-card`, but not `<div` */
const COMPONENT_TAG = /<([A-Z]\w+|[a-z]\w*(?:-\w+)+)\b/g;
const HAS_COMPONENTS = /\.(?:vue|svelte|astro|tsx|jsx)$/i;
/** Many React apps, and most plugins for WordPress, write their elements in files that end in `.js`. */
const PLAIN_SCRIPT = /\.[cm]?js$/i;
const LINE_WITH_ELEMENT = /^\s*(?:return\s*\(?\s*)?<(?:[A-Z][\w.]*|[a-z]+\s+className=)/m;

const hasElements = ({ path, text }: SourceFile): boolean =>
  PLAIN_SCRIPT.test(path) && LINE_WITH_ELEMENT.test(text);

export const laysOutScreen = (file: SourceFile): boolean => SCREEN_FILE.test(file.path) || hasElements(file);

export interface Place {
  file: SourceFile;
  line: number;
}

const placesOf = new WeakMap<Snapshot, Map<string, Place[]>>();

/** Everywhere it is put, in other files than its own. */
export function placesShowing(component: SourceFile, snapshot: Snapshot): Place[] {
  const { path } = component;
  if (!HAS_COMPONENTS.test(path) && !hasElements(component)) return [];
  let places = placesOf.get(snapshot);
  if (!places) placesOf.set(snapshot, (places = findPlaces(snapshot)));
  return (places.get(componentName(path)) ?? []).filter(({ file }) => file.path !== path);
}

function findPlaces({ files }: Snapshot): Map<string, Place[]> {
  const places = new Map<string, Place[]>();
  for (const file of files.values()) {
    if (!laysOutScreen(file)) continue;
    for (const [line, text] of file.text.split("\n").entries()) {
      for (const [, tag] of text.matchAll(COMPONENT_TAG)) {
        const name = sameSpelling(tag);
        const known = places.get(name);
        if (known) known.push({ file, line });
        else places.set(name, [{ file, line }]);
      }
    }
  }
  return places;
}

/** `cards/UserCard.vue` and `UserCard/index.tsx` are both "usercard". */
function componentName(path: string): string {
  const [folder = "", file] = path.split("/").slice(-2);
  const name = (file ?? folder).replace(/\..*$/, "");
  return sameSpelling(/^index$/i.test(name) ? folder : name);
}

const sameSpelling = (name: string): string => name.replaceAll("-", "").toLowerCase();
