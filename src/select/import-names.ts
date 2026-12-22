/**
 * Follows the use of classes and other named things in languages where a file is found by what it declares, not by its path:
 * Java, Kotlin, Scala, C#, Visual Basic, Swift, Objective-C, PHP, Ruby, Elixir, and the page templates that use them.
 */
import type { Snapshot, SourceFile } from "../types.ts";
import { closestTo } from "./imports.ts";
import { addTo } from "./lists.ts";

const FAMILIES: string[][] = [
  ["Java", "Kotlin", "Scala", "Groovy", "JSP"],
  ["C#", "Visual Basic", "F#", "Razor", "XAML", "ASP.NET pages"],
  ["Swift", "Objective-C"],
  ["PHP", "Blade", "Twig", "Smarty"],
  ["Ruby", "ERB", "Haml", "Slim"],
  ["Elixir"],
];

/** The things a file offers to others. In Kotlin a screen is a function that starts with a capital letter. */
const DECLARATION =
  /\b(?:class|struct|enum|interface|protocol|object|record|trait|actor|module|defmodule|@interface|typealias|fun)\s+(?:[\w]+(?:\.|::))*([A-Z]\w{2,100})/g;
const NAME = /\b[A-Z]\w{2,100}/g;
/** `use App\Billing\Plan`, `import com.shop.billing.Plan`: the folder before the name settles which `Plan` is meant. */
const NAME_WITH_FOLDER = /(\w+)[.\\]([A-Z]\w{2,100})/g;

/** A name declared this often says nothing. */
const MOST_DECLARATIONS = 12;

export function namedTypeFinder(snapshot: Snapshot): (file: SourceFile) => string[] {
  const familyOf = new Map(
    FAMILIES.flatMap((family) => family.map((language) => [language, family[0]!] as const)),
  );
  const declaredIn = new Map<string, string[]>();
  for (const file of snapshot.files.values()) {
    const family = familyOf.get(file.language ?? "");
    if (!family) continue;
    for (const name of new Set([...file.text.matchAll(DECLARATION)].map((match) => match[1]!))) {
      addTo(declaredIn, `${family} ${name}`, file.path);
    }
  }

  return (file) => {
    const family = familyOf.get(file.language ?? "");
    if (!family) return [];
    const folders = new Map<string, string>();
    for (const match of file.text.matchAll(NAME_WITH_FOLDER)) folders.set(match[2]!, match[1]!.toLowerCase());
    const found: string[] = [];
    for (const name of new Set(file.text.match(NAME))) {
      const paths = declaredIn.get(`${family} ${name}`);
      if (!paths || paths.length > MOST_DECLARATIONS || paths.includes(file.path)) continue;
      const folder = folders.get(name);
      const inFolder = folder ? paths.filter((path) => path.toLowerCase().includes(`/${folder}/`)) : [];
      found.push(closestTo(file.path, inFolder.length > 0 ? inFolder : paths));
    }
    return found;
  };
}
