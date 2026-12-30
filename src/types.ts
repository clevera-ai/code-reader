/**
 * The words this reader uses. Start here, then read `main.ts`.
 *
 * The path of the data:  fetch → select → protect → read → protect → outbound
 * Only the files in `outbound/` open a connection. Clevera receives `Result`, below, at the end. All
 * calls to Clevera, with what they carry before that, are in `outbound/clevera.ts`.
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
  /** One plain sentence that says what, and leaves who, on which plan and what must be true first to the fields below. */
  statement: string;
  steps: string[];
  /** Words on screen, exactly as written there. */
  labels: string[];
  values: { name: string; value: string }[];
  roles: string[];
  plans: string[];
  /** What else must be true first, each in a few words: "The media path is set", "macOS or Linux". */
  needs: string[];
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
  /** New facts that were held back by the safety check. Known ones are in `held`. */
  facts_held: number;
  /** Units left for the next run. */
  not_read: number;
  /** Facts the second model could not check in this run. */
  facts_unchecked: number;
  /** True when every unit was read, every fact settled and every fact checked. */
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
  /** The README and the like. Only asked what the app includes and what it doesn't (`read/what-exists.ts`). */
  about: { path: string; text: string }[];
  /** Text on screen in the app's own language, by key; kept apart per app in a monorepo. */
  wording: Wording[];
  /** Project files such as package.json. Used here to find the apps and follow imports; no model ever gets them. */
  manifests: Map<string, string>;
  /** Other repositories of the same product, which the workflow file names. Lines are looked up there; no fact is written about them. */
  others?: OtherRepository[];
}

export interface OtherRepository {
  /** `acme/core` */
  name: string;
  snapshot: Snapshot;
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
  /** Texts from a file such as `team.json` are under `team.invite`, and under `invite` too when no other file has that key. */
  texts: Map<string, string>;
  /** The names of those files, such as `team`. */
  namespaces: string[];
}

/** `interface text` is not lost: it is taken apart by key and goes along with the files that use it. */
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
  | "interface text"
  | "other language"
  | "not used"
  | "not source code"
  | "link or unsafe path"
  | "another repository";

/** What the plan decided about reading a repository. `shared` files go along with every unit. */
export interface ReadingPlan {
  product: string;
  shared: string[];
  /** A file, or a folder with everything in it. */
  skip: { path: string; reason: string }[];
  /** Goes along with every unit too. */
  appRules: AppRules;
}

/** What holds for the whole app, worked out once from all code that decides it. */
export interface AppRules {
  /** Who may do what (`read/app-rules.ts`). */
  access: KnownRules;
  /** How a customer gets to each part, and what hides it. */
  sections: KnownRules;
  /** Where the button is that keeps a change, when it isn't beside what was changed. */
  saving: KnownRules;
  /** Which roles, plans, teams, editions and modes a customer can really get, and which only the code names (`read/what-exists.ts`). */
  existing: KnownRules;
}

export interface KnownRules {
  rules: AppRule[];
  /** What they were worked out from, as path → hash, or for `existing` as what was looked up → hash of what was found. */
  hashes: Record<string, string>;
}

export interface AppRule {
  /** An action, a part of the app, or a thing it may have. */
  what: string;
  /** Who may do it, how one gets there, or whether it is there. */
  rule: string;
  files: string[];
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
  /** The app in one sentence, by the plan. */
  product: string;
  /** How many files there were when the plan was made; a repository that outgrew its plan gets a new one. */
  plannedFiles: number;
  units: NotedUnit[];
  shared: string[];
  /** Notes of an earlier version lack some; they are then worked out in the next run that reads something. */
  appRules?: Partial<AppRules>;
  /** The commit in which each other repository was searched, by its name. */
  others?: Record<string, string>;
  /** Where each fact comes from. */
  evidence: Record<string, Evidence>;
  /** Files and folders the plan decided hold nothing for customers, with the reason. */
  skipped: { path: string; reason: string }[];
  /** Facts the next run must look at again: their code changed, but this run could not settle what that means. */
  unsettled: string[];
  /** Facts the second model has not checked yet. */
  unchecked: string[];
  /** The latest facts that left the code. When one comes back (a revert), it gets its old id. */
  gone: (KnownFact & Evidence)[];
}

export interface NotedUnit extends Unit {
  /** The files as they are in `commit`: path → hash. */
  hashes: Record<string, string>;
  /** Hash of the on-screen text these files use, which lives in other files. */
  wording: string;
  /** "waiting": what is in it now was not read yet. */
  state: "read" | "waiting";
}

export interface Evidence {
  unit: string;
  files: string[];
  /** Other units that show the same thing. */
  also?: string[];
  /** Names whose lines in another repository prove the fact. */
  elsewhere?: string[];
}
