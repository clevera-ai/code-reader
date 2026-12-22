/**
 * Finds the page templates that a file shows. Code names them in a text: `render("team/invite.html")`, `view('team.invite')`,
 * `Inertia::render('team/invite')`, `R.layout.team_invite`. Some frameworks go by the names of folders instead.
 */
import type { Snapshot, SourceFile } from "../types.ts";
import { closestTo } from "./imports.ts";
import { isScreen } from "./screens.ts";
import { addTo } from "./lists.ts";

/** Two or more names with a slash or dot between them, in quotes. */
const TEMPLATE_IN_QUOTES = /["'`]([\w@-]{1,80}(?:(?:::|[./])[\w-]{1,80}){1,8})["'`]/g;
/** Android numbers its screens under their file names. */
const ANDROID_LAYOUT = /\bR\.layout\.(\w+)|@layout\/(\w+)|\b([A-Z]\w+)Binding\b/g;
/** How much of a path can be left out in front: `team/invite` for `resources/views/team/invite.blade.php`. */
const MOST_FOLDERS_IN_A_NAME = 5;

export function screenFinder(snapshot: Snapshot): (file: SourceFile) => string[] {
  const templates = new Map<string, string[]>();
  const add = (name: string, path: string) => addTo(templates, name, path);
  for (const { path } of snapshot.files.values()) {
    if (!isScreen(path)) continue;
    const parts = plainName(path).split("/");
    for (let count = 2; count <= Math.min(MOST_FOLDERS_IN_A_NAME, parts.length); count++) {
      add(parts.slice(-count).join("/"), path);
    }
    if (path.includes("/res/layout")) add(`layout ${parts.at(-1)!}`, path);
    const controller = controllerOf(path);
    if (controller) add(controller, path);
    add(`twin ${path}`, path);
    add(`twin ${withoutEnding(path)}`, path);
  }

  return (file) => {
    const found: string[] = [];
    const show = (name: string) => {
      const paths = templates.get(name);
      if (paths) found.push(closestTo(file.path, paths));
    };
    for (const match of file.text.matchAll(TEMPLATE_IN_QUOTES))
      show(plainName(match[1]!.replaceAll("::", "/")));
    for (const match of file.text.matchAll(ANDROID_LAYOUT)) {
      show(`layout ${match[1] ?? match[2] ?? withUnderscores(match[3]!)}`);
    }
    found.push(...(templates.get(controllerName(file.path)) ?? []));
    found.push(...(templates.get(`twin ${withoutEnding(file.path)}`) ?? []));
    return found;
  };
}

/** Angular and .NET: `invite.component.html` belongs to `invite.component.ts`, `Invite.xaml` to `Invite.xaml.cs`. */
function withoutEnding(path: string): string {
  return path.replace(/\.\w+$/, "");
}

/** Rails and ASP.NET: `app/views/admin/rules/new.haml` belongs to `app/controllers/admin/rules_controller.rb`. */
function controllerOf(template: string): string | null {
  const place = /^(.*)\/views\/(.+)\/[^/]+$/i.exec(template);
  return place && controllerKey(place[1]!, place[2]!);
}

function controllerName(path: string): string {
  const place = /^(.*)\/controllers\/(.+?)_?controller\.\w+$/i.exec(path);
  return place ? controllerKey(place[1]!, place[2]!) : "";
}

function controllerKey(app: string, name: string): string {
  return `controller ${app}/${name.replace(/[_-]/g, "").toLowerCase()}`;
}

/** Without extensions, in small letters, and with slashes for dots: the form in which code and paths can be compared. */
function plainName(name: string): string {
  const slash = name.lastIndexOf("/");
  const withoutExtension =
    slash < 0
      ? name.replace(/\.(?:html?|tmpl|twig|erb|jinja2?|ejs|hbs)$/, "")
      : name.slice(0, slash + 1) + name.slice(slash + 1).split(".")[0];
  return withoutExtension.replaceAll(".", "/").toLowerCase();
}

/** `TeamInvite` → `team_invite` */
function withUnderscores(name: string): string {
  return name.replace(/(?<=[a-z0-9])(?=[A-Z])/g, "_").toLowerCase();
}
