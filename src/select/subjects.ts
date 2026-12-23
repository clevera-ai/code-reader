/** The words by which `code-about.ts` finds the code of a subject. */

export interface Subject {
  /** What makes a whole file one about the subject. */
  inName: RegExp;
  /** What makes a single line one about it. */
  inLine: RegExp;
}

const RULES_IN_NAME =
  /polic(?:y|ies)|permission|authori[sz]|abilit(?:y|ies)|guards?\b|middleware|roles?\b|entitle|licen[sc]e|paywall|\bplans?\b/i;
/** A place where code asks whether something is allowed. */
const ASKS_FOR_ACCESS = new RegExp(
  [
    /authori[sz]e(?!d?_?(?:url|uri))/,
    /permi(?:ssion|tted)/,
    /forbidden|access_?denied/,
    /\b(?:current)?_?user_?can\b|\b(?:can|cannot|allows|denies)\s*[(?!]|\b(?:can|cannot)_[a-z]/,
    /\bis_?(?:admin|owner|staff|manager|moderator|superuser|guest|plus|pro|premium|free|paid|trial|community|enterprise)\b/,
    /(?:has|require|check|ensure|with)_?(?:any_?)?(?:role|plan|licen[sc]e|access|admin|owner|login)/,
    /preauthorize|rolesallowed|login_required|before_action.*(?:require|auth)|middleware\(/,
    // An attribute, annotation or decorator above the code it protects.
    /(?:^|\s)(?:@|#\[|\[)\w*(?:requires?|allowed|only)\w+/,
  ]
    .map(({ source }) => source)
    .join("|"),
  "i",
);

/** Who may do what: policies, guards, roles, plans, and the places that ask them. */
export const ACCESS: Subject = { inName: RULES_IN_NAME, inLine: ASKS_FOR_ACCESS };

/** Of the file itself: a folder named "features" holds all kinds of code. Folders of routes hold only those. */
const SECTIONS_IN_NAME = new RegExp(
  [
    /(?:^|\/)routes?\/[^/]+$/,
    /(?:^|[/_.-])(?:nav(?:igation|bar)?|menus?|side_?bar|routes?|router|routing|tabs|features?|flags|toggles)(?:[_.-][^/]*)?$/,
    /(?:Navigation|Navbar|Menu|Sidebar|Routes?|Router|Tabs|Features?|Flags)\.\w+$/,
  ]
    .map(({ source }) => source)
    .join("|"),
);
/** A switch of the whole installation, a setting that shows others, or a check of the platform. */
const ASKS_FOR_SWITCH =
  /\bfeatures?[_.([A-Z]|feature_?(?:flag|enabled)|\bflags?[.[(]|\w[_.]?enabled\?|\b(?:is|has|if)_?\w*enabled\b|experiment(?:al|s)?\b|\bbeta\b|\badvanced(?:_?settings|_?mode)?\b|\bis_?(?:ios|android|mobile|desktop|web|windows|mac_?os|linux)\b|\bplatform\s*(?:\.|===?|::)/i;

/** How a customer gets to each part of the app, and what hides it: menus, pages, switches. */
export const SECTIONS: Subject = { inName: SECTIONS_IN_NAME, inLine: ASKS_FOR_SWITCH };

const SUBMITS =
  /type=["'{]*submit|\b(?:on|handle)_?submit\b|\bhtmlType\b.*submit|\bform=["'{:]|<form\b|\bform_(?:with|for)\b|\bBeginForm\b|asp-action=|\.submit\b|\bsave(?:All)?(?:Changes|Settings)?["')<]/i;

/** Which button keeps a change: forms, and what submits them. No file is only about that. */
export const SAVING: Subject = { inName: /(?!)/, inLine: SUBMITS };
