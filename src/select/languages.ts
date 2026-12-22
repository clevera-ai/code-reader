/**
 * Which language a file is written in. A file of a kind we don't know is still read, grouped by its folder.
 *
 * What knowing the language adds: a name for the receipt, how its comments look (comments must never end up in a fact), and
 * whether it describes a screen.
 */
import { LANGUAGES, type CommentStyle, type Language } from "./language-list.ts";

const BY_EXTENSION = new Map<string, Language>();
for (const language of LANGUAGES) {
  for (const extension of language.extensions) BY_EXTENSION.set(extension, language);
}

/** The path without the part number a very large file gets; see `fetch/large-files.ts`. */
export function realPath(path: string): string {
  const part = path.lastIndexOf(" (part ");
  return part > 0 && path.endsWith(")") ? path.slice(0, part) : path;
}

export function languageOf(path: string): Language | null {
  const name = realPath(path)
    .slice(path.lastIndexOf("/") + 1)
    .toLowerCase();
  const lastDot = name.lastIndexOf(".");
  if (lastDot < 0) return null;
  // `blade.php` is two extensions long, so the longer one is tried first.
  const dotBefore = name.lastIndexOf(".", lastDot - 1);
  const long = dotBefore >= 0 ? BY_EXTENSION.get(name.slice(dotBefore + 1)) : undefined;
  return long ?? BY_EXTENSION.get(name.slice(lastDot + 1)) ?? null;
}

/** Comments in a kind of file we don't know: the three most common styles. */
export const UNKNOWN_COMMENTS: CommentStyle = {
  line: ["//", "#"],
  block: [
    ["/*", "*/"],
    ["<!--", "-->"],
  ],
};
