/**
 * Many lists that customers choose from are not code: the languages stand in a settings file, and every app that can be
 * connected has a small file of its own. The change of such a file doesn't show what it is for. So the lines that use it go
 * along with it, and for a new one the others of its kind.
 */
import { languageOf } from "../select/languages.ts";
import { placesNaming } from "../select/find-lines.ts";
import type { Snapshot } from "../types.ts";

const MOST_FILES = 5;
const FEWEST_OF_A_KIND = 3;
const NAMED = 5;

/** Empty when none of these files is a list or settings. */
export function whatListsAreFor(paths: string[], snapshot: Snapshot): string {
  const lists = paths.filter((path) => languageOf(path)?.kind === "settings" && snapshot.files.has(path));
  return lists
    .slice(0, MOST_FILES)
    .flatMap((path) => {
      const [name] = path.split("/").slice(-1);
      const others = ofTheSameKind(path, snapshot);
      if (others.length >= FEWEST_OF_A_KIND) {
        const some = others.slice(0, NAMED).join(", ");
        return `${path} is one of ${others.length + 1} files of this kind, such as ${some}. Customers meet it where they meet those.`;
      }
      const places = placesNaming(name, snapshot, (other) => paths.includes(other));
      return places.map((place) => `${path} is used in ${place.path}:\n${place.lines}`);
    })
    .join("\n\n");
}

/** `apps/one/config.json`, `apps/two/config.json` */
function ofTheSameKind(path: string, { files }: Snapshot): string[] {
  const parts = path.split("/");
  if (parts.length < 3) return [];
  const [start, name] = [`${parts.slice(0, -2).join("/")}/`, parts.at(-1)!];
  return [...files.keys()].filter((other) => {
    const rest = other.startsWith(start) ? other.slice(start.length).split("/") : [];
    return other !== path && rest.length === 2 && rest[1] === name;
  });
}
