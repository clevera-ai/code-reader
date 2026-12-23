/**
 * Which files are a screen, or the start of one. A screen is where a reading unit begins. The rules look at the kind of file
 * and at names that mean the same in nearly every framework.
 */
import { languageOf, realPath } from "./languages.ts";

/** Folders that hold whole screens, one file or folder for each. */
const SCREEN_FOLDER = /(?:^|\/)(?:pages?|views?|screens?|routes?|templates?|scenes?|windows)\//i;
/** Folders that hold parts of screens. */
const PART_FOLDER =
  /\/(?:components?|partials?|shared|common|includes?|ui|_[^/]+|layouts|widgets?|elements|blocks)\//i;
/** Names given to whole screens: `InviteScreen.kt`, `TeamViewController.swift`, `settings_page.dart`, `invite.page.ts`. */
const SCREEN_NAME =
  /(?:Screen|Page|Activity|Fragment|ViewController|Window|Dialog|Scene|Form|View)\.(?:kt|java|swift|m|mm|cs|vb|dart|tsx|jsx|vue|svelte|xaml|axaml|js)$|[_.-](?:screen|page|view|dialog|form)\.(?:dart|html|tsx?|jsx?|vue)$/;
/** Next.js, SvelteKit and similar frameworks give every screen file the same name. */
const FRAMEWORK_SCREEN =
  /(?:^|\/)(?:page\.(?:tsx|jsx|js)|\+page\.svelte|index\.(?:astro|cshtml)|[^/]+\.(?:storyboard|xib))$/;
/** Android's screens in XML; `item_` and `row_` are lines of a list. */
const ANDROID_LAYOUT = /\/res\/layout[^/]*\/(?!item_|row_|list_item|include_|view_)[^/]+\.xml$/;
/** A template whose name starts with an underscore is part of another one in most template languages. */
const PART_NAME = /(?:^|\/)_[^/]+$/;
/** Commands of a program without screens are its screens: `cmd/invite.go`, `commands/invite.ts`. */
const COMMAND = /(?:^|\/)(?:cmd|commands?|cli)\/.*\.(?:go|rs|py|ts|js|rb|php|cs|java|kt|swift|ex)$/i;

export function isScreen(anyPath: string): boolean {
  const path = realPath(anyPath);
  if (path !== anyPath || PART_NAME.test(path)) return false;
  if (FRAMEWORK_SCREEN.test(path) || ANDROID_LAYOUT.test(path)) return true;
  const kind = languageOf(path)?.kind;
  const folder = SCREEN_FOLDER.exec(path);
  const inside = folder ? path.slice(folder.index + folder[0].length - 1) : "";
  if (folder && PART_FOLDER.test(inside)) return false;
  if (SCREEN_NAME.test(path)) return true;
  if (kind === "screen") return folder !== null || !PART_FOLDER.test(path);
  return folder !== null && /\.(?:tsx|jsx)$/.test(path);
}

/** Read as a unit of its own when the app has no screens, such as a command line program. */
export function isCommand(path: string): boolean {
  return COMMAND.test(path);
}
