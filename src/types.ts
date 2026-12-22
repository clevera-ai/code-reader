/**
 * The words this reader uses. Start here, then read `main.ts`.
 *
 * The path of the data:  fetch → select → protect → read → protect → outbound
 * Only the files in `outbound/` open a connection. What Clevera receives is `Result`, below, and nothing else.
 */

// ---------------------------------------------------------------- What Clevera receives

/** One thing a customer of the app can see or do, in plain language. */
export interface Fact {
  kind: "task" | "screen" | "action" | "field" | "limit" | "permission" | "message" | "setting";
  /** The menu item a customer opens to get there. */
  area: string;
  screen: string;
  /** Address pattern of the page, such as /clients/{id}; often empty. */
  route: string;
  /** One plain sentence. */
  statement: string;
  steps: string[];
  /** Words on screen, exactly as written there. */
  labels: string[];
  values: { name: string; value: string }[];
  roles: string[];
  plans: string[];
  /** False when the code turns the feature off. */
  available: boolean;
  gate: "none" | "flag" | "plan" | "role" | "unknown";
}

/** A fact Clevera already has. Its id never changes, whatever happens to the code. */
export type KnownFact = Fact & { id: string };

/** Everything a finished run sends to Clevera. */
export interface Result {
  kind: "first" | "update";
  commit: string;
  changes: { id: string; change: "new" | "wording" | "meaning"; why: string; fact: Fact }[];
  /** Looked at again; nothing changed. */
  same: string[];
  /** Its code was read and it is no longer true. A fact that was not reached is in no list at all. */
  absent: { id: string; why: string }[];
  /** Its code changed, but the new text did not pass the safety check. */
  held: { id: string; why: string }[];
  /** Notes for the next run, encrypted here with a key Clevera does not have (`notes/seal.ts`). */
  sealed: string;
  receipt: Receipt;
}

/** Counts, so that nothing is left out silently. */
export interface Receipt {
  files_total: number;
  files_read: number;
  files_skipped: number;
  units_total: number;
  units_read: number;
  secrets_hidden: number;
  facts_blocked: number;
  facts_held: number;
  not_read: number;
  /** True when no part of the product is left for the next run. */
  complete: boolean;
  resumed: boolean;
  languages: { name: string; files: number; read: boolean }[];
  models: string[];
  usd: number;
  seconds: number;
}

// ---------------------------------------------------------------- What stays in the run

/** One commit, read in memory. Never written to disk, never run. */
export interface Snapshot {
  commit: string;
  /** Files a model may read, secrets already hidden. */
  files: Map<string, SourceFile>;
  /** What happened to every other file, and why. */
  leftOut: { path: string; reason: LeftOutReason }[];
  secretsHidden: number;
  /** Text on screen in the app's own language, by key; kept apart per app in a monorepo. */
  wording: Wording[];
  /** Project files such as package.json. Used here to find the apps and follow imports; no model ever gets them. */
  manifests: Map<string, string>;
}

export interface SourceFile {
  /** A file too large to read at once is held in parts: `a/b.ts`, `a/b.ts (part 2)`, and so on. */
  path: string;
  text: string;
  /** Same content, same hash: this is how a moved file is recognised. */
  hash: string;
  /** Null for a kind of file we have no rules for; it is then grouped by folder. */
  language: string | null;
  tokens: number;
}

export interface Wording {
  /** Folder of the app the text belongs to; "" for the whole repository. */
  root: string;
  texts: Map<string, string>;
}

export type LeftOutReason =
  | "hidden file"
  | "secret or key file"
  | "data file"
  | "dependency"
  | "build output"
  | "generated"
  | "test"
  | "infrastructure"
  | "documentation"
  | "binary"
  | "too large"
  | "database migration"
  | "other language"
  | "not source code"
  | "link or unsafe path";

/** What the plan decided about reading a repository. `shared` files go along with every unit. */
export interface ReadingPlan {
  product: string;
  shared: string[];
  /** A file, or a folder with everything in it. */
  skip: { path: string; reason: string }[];
}

/** What the planner sees of a repository: names and sizes, never contents. */
export interface RepositoryMap {
  /** The folder this map shows; "" for the whole repository. */
  folder: string;
  files: number;
  tokens: number;
  /** All programming languages in the commit, most files first. `read` is false when none of its files can be read. */
  languages: { name: string; files: number; read: boolean }[];
  /** The separate apps and packages, by their project files. */
  apps: { root: string; name: string; files: number; tokens: number }[];
  folders: FolderSummary[];
  /** Files most others import: candidates for `shared`. */
  oftenUsed: { path: string; usedBy: number; tokens: number }[];
}

export interface FolderSummary {
  path: string;
  /** With everything below it. */
  files: number;
  tokens: number;
  /** Files directly in this folder; cut short, see `files`. */
  names: string[];
  /** True when its subfolders are not listed: ask for the map of this folder to see them. */
  more: boolean;
}

/** Files that are read together, usually one screen with what it uses. */
export interface Unit {
  /** Made once and kept in the notes; never derived from a path, so moving files changes nothing. */
  id: string;
  /** For people and models: the screen or folder. */
  name: string;
  files: string[];
}

/** What one run remembers for the next. Names files, so it leaves the run only encrypted. */
export interface Notes {
  version: 2;
  commit: string;
  units: (Unit & { hashes: Record<string, string>; state: "read" | "waiting" })[];
  shared: string[];
  /** Which unit and files each fact rests on. */
  evidence: Record<string, { unit: string; files: string[] }>;
  /** Units the plan decided hold nothing for customers, with the reason. */
  skipped: { path: string; reason: string }[];
}
