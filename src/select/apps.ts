/**
 * The separate apps and packages of a repository. One repository can hold a website, a phone app and shared packages; each
 * has a project file of its own, and that file is how they are found.
 */

export interface App {
  /** Its folder with a slash at the end; "" for the top of the repository. */
  root: string;
  /** The names other packages import it by. A folder can be two at once, such as a Go module with a website in it. */
  names: string[];
}

/** Project files by name. Their text stays in the run: a model never gets them. */
const PROJECT_FILE =
  /(?:^|\/)(?:package\.json|composer\.json|Gemfile|go\.mod|pom\.xml|build\.gradle(?:\.kts)?|[^/]+\.(?:csproj|fsproj|vbproj)|Cargo\.toml|pyproject\.toml|setup\.py|manage\.py|mix\.exs|pubspec\.yaml|Package\.swift|Podfile|CMakeLists\.txt|artisan)$/;

/** Read for what they say about import names (tsconfig) and about repositories inside this one (.gitmodules). */
const HELPER_FILE = /(?:^|\/)(?:(?:ts|js)config(?:\.[\w-]+)?\.json|\.gitmodules)$/;

/** An Xcode project is a folder, `Name.xcodeproj/`; the app lies beside it. */
const XCODE_PROJECT = /^(.*\/)?[^/]+\.xcodeproj\/project\.pbxproj$/;

export function isManifest(path: string): boolean {
  if (/(?:^|\/)node_modules\//.test(path)) return false;
  return PROJECT_FILE.test(path) || HELPER_FILE.test(path) || XCODE_PROJECT.test(path);
}

/** True for the file that makes a folder an app or package, not for its helpers. */
export function isProjectFile(path: string): boolean {
  return PROJECT_FILE.test(path);
}

/** With a slash at the end; "" for a file at the top. */
export function folderOf(path: string): string {
  return path.slice(0, path.lastIndexOf("/") + 1);
}

/** All apps, with their folders in alphabetical order. The whole repository always counts as one. */
export function appsOf(manifests: Map<string, string>): App[] {
  const names = new Map<string, string[]>([["", []]]);
  for (const [path, text] of manifests) {
    if (HELPER_FILE.test(path)) continue;
    const root = XCODE_PROJECT.exec(path)?.[1] ?? (XCODE_PROJECT.test(path) ? "" : folderOf(path));
    const name = packageName(path, text);
    names.set(root, [...(names.get(root) ?? []), ...(name === "" ? [] : [name])]);
  }
  return [...names].map(([root, names]) => ({ root, names })).sort((a, b) => (a.root < b.root ? -1 : 1));
}

function packageName(path: string, text: string): string {
  if (path.endsWith("package.json") || path.endsWith("composer.json")) return nameInJson(text);
  if (path.endsWith("go.mod")) return /^module\s+(\S+)/m.exec(text)?.[1] ?? "";
  if (path.endsWith("pubspec.yaml")) return /^name:\s*([\w-]+)/m.exec(text)?.[1] ?? "";
  if (path.endsWith("Cargo.toml") || path.endsWith("pyproject.toml")) {
    return /^name\s*=\s*"([^"\n]+)"/m.exec(text)?.[1] ?? "";
  }
  return "";
}

function nameInJson(text: string): string {
  try {
    const name: unknown = JSON.parse(text).name;
    return typeof name === "string" ? name : "";
  } catch {
    // A project file with a mistake in it: its app is found all the same, only without a name.
    return "";
  }
}

/** Package name → its folder. When two have the same name, the outer one is meant; the other is mostly an example. */
export function rootsByName(apps: App[]): Map<string, string> {
  const roots = new Map<string, string>();
  for (const app of apps) {
    for (const name of app.names) {
      if (!roots.has(name)) roots.set(name, app.root);
    }
  }
  return roots;
}

/** Finds the closest app folder above a file. */
export function appFinder(apps: App[]): (path: string) => string {
  const roots = new Set(apps.map((app) => app.root));
  return (path) => {
    let folder = folderOf(path);
    while (folder !== "" && !roots.has(folder)) folder = folderOf(folder.slice(0, -1));
    return folder;
  };
}
