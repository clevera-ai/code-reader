/**
 * What must never be in a fact, recognised by its look alone: secrets, addresses, file names and hidden signs.
 * Whether something was copied from this code is checked in `traces.ts`.
 */
import { HIDDEN, hideSecrets } from "./secrets.ts";

/** Reasons quote nothing: they are shown in the run and, as counts, in Clevera. */
export interface Telltale {
  reason: string;
  /** The parts of a text that match, for the rules that make exceptions. */
  find: (text: string) => string[];
  /** Fine when the app itself shows it to people, such as its support address. */
  isFineOnScreen: boolean;
}

function matches(shape: RegExp): (text: string) => string[] {
  return (text) => text.match(shape) ?? [];
}

/** Addresses made up for examples, such as jane@example.com. */
const EXAMPLE = /(?:^|[@.])(?:example|company|yourcompany|domain|yourdomain|acme)\.\w+$/i;
const EMAIL = /[\p{L}\d._%+-]{1,64}@[\p{L}\d-]{1,63}(?:\.[\p{L}\d-]{1,63}){1,5}/gu;
const LINK = /\b(?:https?|ftp|wss?|file):\/\/[^\s"')]+|\bwww\.[\w.-]+/gi;
const BARE_DOMAIN =
  /(?<![@\w.-])(?:[a-z\d-]{2,63}\.){1,4}(?:com|io|net|org|dev|app|ai|co|cloud|site|xyz)\b/gi;
const INTERNAL_HOST =
  /\blocalhost\b|\b\d{1,3}(?:\.\d{1,3}){3}\b|\b[\w-]+(?:\.[\w-]+)*\.(?:internal|local|corp|intranet|lan|svc|cluster)\b/gi;
/**
 * These name no machine: every computer's own address, groups that whole networks listen to, and those kept for examples. An
 * app may well tell its users about one, as the default of a setting.
 */
const NO_MACHINE =
  /^(?:localhost|0\.0\.0\.0|127\.[\d.]+|255\.255\.255\.255|2(?:2[4-9]|3\d)\.[\d.]+|192\.0\.2\.\d+|198\.51\.100\.\d+|203\.0\.113\.\d+)$/i;
/** Endings only source files have. `report.csv` or `logo.png` can be something a customer uploads. */
const SOURCE_FILE =
  /[\w@.-]+\.(?:tsx?|jsx?|mjs|cjs|vue|svelte|astro|php|py|rb|erb|haml|go|java|kts?|swift|cs|cshtml|razor|xaml|dart|rs|exs?|scala|sql|twig|tmpl|hbs|ejs|jsp|storyboard|xib|lua|graphql|prisma|proto|cpp|hpp|mm)\b/gi;
/** `Node.js` and the like are names of products. */
const PRODUCT_WITH_ENDING =
  /^(?:node|next|vue|nuxt|three|express|react|chart|d3|moment|ember|backbone)\.js$/i;
/** Folders and a file, or three folders and more. "Yes/No" and "and/or" are not paths. */
const PATH =
  /(?:[\w@.-]+\/){1,12}[\w-]+\.\w{1,8}\b|\b(?:src|app|lib|packages|resources|internal|pkg)\/[\w./-]+/g;
/** Signs without a visible shape, or that turn the direction of the text: a way to smuggle something past a person. */
const INVISIBLE =
  /[\0-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff\u{e0000}-\u{e007f}]/gu;
/** A long piece of mixed letters and digits is a key or an id, whatever it is called. */
const LONG_PIECE = /[A-Za-z0-9+/_=-]{16,}/g;

function findSecrets(text: string): string[] {
  if (text.includes(HIDDEN) || hideSecrets(text).hidden > 0) return [text];
  const pieces = text.match(LONG_PIECE) ?? [];
  return pieces.filter((piece) => hideSecrets(`secret = "${piece}"`).hidden > 0);
}

export const TELLTALES: Telltale[] = [
  { reason: "secret", find: findSecrets, isFineOnScreen: false },
  { reason: "invisible signs", find: matches(INVISIBLE), isFineOnScreen: false },
  {
    reason: "internal host",
    find: (text) => matches(INTERNAL_HOST)(text).filter((host) => !NO_MACHINE.test(host)),
    isFineOnScreen: false,
  },
  {
    reason: "email address",
    find: (text) => matches(EMAIL)(text).filter((email) => !EXAMPLE.test(email)),
    isFineOnScreen: true,
  },
  {
    reason: "link",
    find: (text) =>
      [...matches(LINK)(text), ...matches(BARE_DOMAIN)(text)].filter((link) => !EXAMPLE.test(link)),
    isFineOnScreen: true,
  },
  {
    reason: "file name",
    find: (text) => matches(SOURCE_FILE)(text).filter((name) => !PRODUCT_WITH_ENDING.test(name)),
    isFineOnScreen: false,
  },
  { reason: "file name", find: matches(PATH), isFineOnScreen: false },
];

/** `/clients/{id}/edit`, `/clients/:id`. Nothing else may be in the field for addresses. */
const ROUTE = /^\/(?:(?:[\w~-]{1,60}|:\w{1,40}|\{\w{1,40}\??\}|\[\w{1,40}\])(?:\/|$)){0,12}$/;
const LONGEST_ROUTE = 160;

export function isRoute(route: string): boolean {
  return route.length <= LONGEST_ROUTE && ROUTE.test(route);
}

/** The fixed words of a route, which must all exist in the app; what is filled in is left out. */
export function wordsOfRoute(route: string): string[] {
  return route.split("/").filter((part) => /^[\w~-]+$/.test(part));
}
