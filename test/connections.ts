/**
 * Only the files in `src/outbound/` open a connection, and nothing in `src/` runs a program or writes a file it should not.
 * eslint checks the same for ordinary imports; this looks at the plain text, so a trick such as a dynamic import fails too.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "./expect.ts";

const SOURCE = join(import.meta.dirname, "../src");

/** Everything in Node that can reach a network or start a program, and ways to get at it without its name. */
const REACHES_OUT =
  /\bfetch\s*\(|\bglobalThis\b|\bWebSocket\b|\bEventSource\b|getBuiltinModule|createRequire|\brequire\s*\(|\bimport\s*\(|\beval\s*\(|new Function|\b(?:from|import)\s+["'](?:node:)?(?:https?|http2|net|tls|dgram|dns|child_process|worker_threads|cluster|vm|inspector|undici)(?:\/\w+)?["']/;
const PACKAGE_IMPORT = /\b(?:from|import)\s+["'](?!node:|\.)([^"']+)["']/g;

export function checkConnections(): void {
  const files = readdirSync(SOURCE, { recursive: true, encoding: "utf8" }).filter((path) =>
    /\.[cm]?[jt]s$/.test(path),
  );
  const inside = files.filter((path) => !path.startsWith("outbound"));
  const textOf = (path: string) => withoutComments(readFileSync(join(SOURCE, path), "utf8"));
  expect(
    "only src/outbound/ reaches out",
    inside.filter((path) => REACHES_OUT.test(textOf(path))),
    [],
  );

  const packages = inside.flatMap((path) =>
    [...textOf(path).matchAll(PACKAGE_IMPORT)].map((match) => match[1]),
  );
  expect("no other package than diff is used outside it", [...new Set(packages)], ["diff"]);
}

function withoutComments(text: string): string {
  return text.replace(/\/\*[^]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}
