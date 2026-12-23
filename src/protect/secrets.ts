/**
 * Hides secrets. Runs on every file before anything else sees it, and once more on every text just before it goes to an AI
 * provider. Only the number of secrets found leaves this file, never a secret.
 *
 * A secret is found in one of four ways: by its known shape, by the name it is given (`password = "…"`), as part of an
 * address or connection string, or because it looks random. When in doubt it is hidden: a missing word costs little.
 */
import { SECRET_FORMATS } from "./secret-formats.ts";

export const HIDDEN = "[hidden]";

/** Safe to call again on text that was already cleaned: `[hidden]` is never counted twice. */
export function hideSecrets(text: string): { text: string; hidden: number } {
  let hidden = 0;
  const hide = () => {
    hidden++;
    return HIDDEN;
  };
  let clean = hidePrivateKeys(text, hide);
  for (const format of SECRET_FORMATS) clean = clean.replace(format.shape, hide);
  clean = hideInAddresses(clean, hide);
  clean = hideNamedSecrets(clean, hide);
  clean = hideRandomTexts(clean, hide);
  return { text: clean, hidden };
}

type Hide = () => string;

const KEY_START = /-----BEGIN [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----/g;
const KEY_END = /-----END [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----/g;

/** From the first line to the last. A key that never ends is hidden up to the end of the file. */
function hidePrivateKeys(text: string, hide: Hide): string {
  const pieces: string[] = [];
  let position = 0;
  KEY_START.lastIndex = 0;
  for (let start = KEY_START.exec(text); start; start = KEY_START.exec(text)) {
    pieces.push(text.slice(position, start.index), hide());
    KEY_END.lastIndex = KEY_START.lastIndex;
    const end = KEY_END.exec(text);
    position = end ? KEY_END.lastIndex : text.length;
    KEY_START.lastIndex = position;
  }
  pieces.push(text.slice(position));
  return pieces.join("");
}

/** `postgres://anna:PASSWORD@host`. A part in braces is filled in when the app runs and is no secret. */
const PASSWORD_IN_ADDRESS =
  /(\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@'"`<>]{0,100}:)([^\s/@'"`<>]{3,200})(?=@)/gi;

/** `https://TOKEN@github.com`, as Git and packages take it. A name without digits is a user, not a secret. */
const TOKEN_IN_ADDRESS = /(\b[a-z][a-z0-9+.-]{1,20}:\/\/)(?=[^\s:/@]{0,199}\d)([\w~.-]{12,200})(?=@)/gi;

/** `Server=db;User=sa;Password=PASSWORD;` as .NET and Azure write it. */
const CONNECTION_PART =
  /\b((?:password|pwd|accountkey|sharedaccesskey|sharedsecret)\s{0,3}=\s{0,3})([^;"'`&\s<>]{4,300})(?=[;"'`&\n]|$)/gi;
const CONNECTION_NEARBY =
  /\b(?:server|host|data source|database|initial catalog|user(?: id)?|uid|endpoint|accountname)\s{0,3}=/i;
const NEARBY_CHARACTERS = 300;

function hideInAddresses(text: string, hide: Hide): string {
  const withoutTokens = text.replace(TOKEN_IN_ADDRESS, (_whole, before: string) => before + hide());
  const withoutPasswords = withoutTokens.replace(
    PASSWORD_IN_ADDRESS,
    (whole, before: string, password: string) =>
      /^(?:\$\{|\{|%\(|\[hidden\])/.test(password) ? whole : before + hide(),
  );
  return withoutPasswords.replace(
    CONNECTION_PART,
    (whole, before: string, value: string, position: number) => {
      const around = withoutPasswords.slice(
        Math.max(0, position - NEARBY_CHARACTERS),
        position + NEARBY_CHARACTERS,
      );
      if (isFilledInLater(value) || /^\w+[.(]/.test(value) || !CONNECTION_NEARBY.test(around)) return whole;
      return before + hide();
    },
  );
}

/** Names people give to secrets, as part of a longer name: `stripeSecretKey`, `DB_PASSWORD`, `api-key`. */
const SECRET_NAME =
  /(?:passw(?:or)?d|passphrase|pwd|secret|token|credentials?|(?:api|app|access|private|encryption|signing|auth|master|license|client|webhook|account|shared)[_-]?key|connection[_-]?string|\bsalt|\bpin\b|[_-]key\b|\bkey\b)[\w-]{0,30}/gi;
const PASSWORD_NAME = /passw(?:or)?d|passphrase|pwd/i;

/**
 * What can stand between a name and its value, in all common languages:
 * `= "x"`, `string = "x"`, `: "x"`, `=> 'x'`, `:= "x"`, `: String = "x"`, `, 'x'` (define), `|| "x"`, `?? "x"`, `={"x"}`, `("x"`, `" value="x"`,
 * `</key><string>x`, `>x<`.
 */
const BETWEEN =
  /(?:(?:\s?:\s{0,3}|\s)[\w?.<>&'[\]]{1,40}\s{0,3}=(?!=)>?|["'`\])}]{0,3}[ \t]{0,20}(?:=(?!=)>?|:=?|,|\|\||\?\?|\(|<\/key>\s{0,20}<string>|value\s{0,3}=|>))[ \t]{0,20}\{?[ \t]{0,3}(?:env\([ \t]{0,3})?/y;
const QUOTED_VALUE = /[bruf@$]{0,2}(["'`])((?:(?!\1)[^\\\n]|\\.){4,2000})\1/y;
const BARE_VALUE = /[^\s"'`<>(){}[\],;]{6,500}(?=\s{0,5}(?:$|[\n\r<;#"'&]))/y;

function hideNamedSecrets(text: string, hide: Hide): string {
  const pieces: string[] = [];
  let position = 0;
  for (const match of text.matchAll(SECRET_NAME)) {
    if (match.index < position) continue;
    const value = valueAfter(text, match.index + match[0].length);
    if (!value || !isSecretValue(match[0], value)) continue;
    pieces.push(text.slice(position, value.start), hide());
    position = value.end;
  }
  pieces.push(text.slice(position));
  return pieces.join("");
}

interface Value {
  start: number;
  end: number;
  text: string;
  isQuoted: boolean;
  isAssigned: boolean;
}

function valueAfter(text: string, nameEnd: number): Value | null {
  BETWEEN.lastIndex = nameEnd;
  const between = BETWEEN.exec(text);
  if (!between) return null;
  const isAssigned = between[0].includes("=") && !between[0].includes("=>");
  QUOTED_VALUE.lastIndex = BETWEEN.lastIndex;
  const quoted = QUOTED_VALUE.exec(text);
  if (quoted) {
    const end = QUOTED_VALUE.lastIndex - 1;
    return { start: end - quoted[2]!.length, end, text: quoted[2]!, isQuoted: true, isAssigned };
  }
  // After a comma or a bracket, a value without quotes is another name in the code.
  if (/[,(|?]\s*$/.test(between[0])) return null;
  BARE_VALUE.lastIndex = BETWEEN.lastIndex;
  const bare = BARE_VALUE.exec(text);
  if (!bare) return null;
  return { start: BETWEEN.lastIndex, end: BARE_VALUE.lastIndex, text: bare[0], isQuoted: false, isAssigned };
}

/** Words joined by dots, dashes and the like, without any digit: a name in the code, not a secret. */
const NAMES_ONLY = /^[\p{L}$@]+(?:[._:/\\\s-]+[\p{L}$@]+)*[.:/]?$/u;
/** Rules for a form field, as in `'password' => 'required|min:8'`. They are facts a customer needs. */
const FIELD_RULES =
  /^(?:required|nullable|sometimes|string|confirmed|present|filled|bail|min|max|digits|size)(?:[|:,]|$)/;
const LOWER_CASE_WORDS = /^[a-z]+(?:[ -][a-z]+)*$/;

function isSecretValue(name: string, value: Value): boolean {
  const { text } = value;
  if (isFilledInLater(text) || FIELD_RULES.test(text)) return false;
  if (/^(?:https?:|\.{0,2}\/|#|\/\^|\^)/.test(text)) return false;
  const digits = text.match(/\d/g)?.length ?? 0;
  // Words on a screen in another language, unless a password is set to something with a digit: `password = "geheimniß9"`.
  if (/[^\p{ASCII}]/u.test(text) && !(PASSWORD_NAME.test(name) && value.isAssigned && digits > 0))
    return false;
  const hasLetter = /[A-Za-z]/.test(text);
  if (PASSWORD_NAME.test(name)) {
    // "Password" and "Mot de passe" are words on a screen; `= "letmein"` is somebody's password.
    if (LOWER_CASE_WORDS.test(text)) return value.isQuoted && value.isAssigned && !PASSWORD_NAME.test(text);
    if (/\s/.test(text) || NAMES_ONLY.test(text) || !hasLetter) return false;
    return value.isQuoted || (digits > 0 && !looksLikeWords(text));
  }
  if (/\s/.test(text) || NAMES_ONLY.test(text) || !hasLetter || text.length < 8) return false;
  return digits >= 2 && !looksLikeWords(text);
}

/** `${DB_PASSWORD}`, `{{ token }}`, `<your-key>`, `%s`, `$PASSWORD`, `process.env.KEY`: the real value is somewhere else. */
function isFilledInLater(value: string): boolean {
  return /\[hidden\]|\$\{|\{\{|\$\(|#\{|%[sdv(]|^\$\w+$|^<[^>]*>?$|^\{\w*\}$|\benv\.|^[xX*.•]+$|^\w+\(/.test(
    value,
  );
}

/** Texts in quotes, or after `=` or `:`, long enough for a key. */
const LONG_TEXT = /(["'`]|[=:]\s{0,2})([A-Za-z0-9+/=_-]{24,2000})(?=["'`\s;,<&]|$)/g;
const HEX_FROM_LENGTH = 32;
/** Entropy in bits per character: English words stay below 4, random letters and digits come close to 6. */
const RANDOM_FROM_BITS = 4.1;

function hideRandomTexts(text: string, hide: Hide): string {
  return text.replace(LONG_TEXT, (whole, before: string, value: string) =>
    looksRandom(value) ? before + hide() : whole,
  );
}

function looksRandom(value: string): boolean {
  if (!/\d/.test(value) || !/[A-Za-z]/.test(value)) return false;
  // Sixteen different signs never reach the limit below, so keys of this kind are recognised by their length.
  if (/^[0-9a-fA-F]+$/.test(value)) return value.length >= HEX_FROM_LENGTH;
  return (
    /[a-z]/.test(value) &&
    /[A-Z]/.test(value) &&
    entropyOf(value) > RANDOM_FROM_BITS &&
    !looksLikeWords(value)
  );
}

/** `components/v2/InviteMembers` holds letters and digits too, but most of it is words. */
function looksLikeWords(value: string): boolean {
  const withoutWords = value.replace(/[A-Z]?[a-z]{3,}|[A-Z]{4,}|(?:19|20)\d\d[_-]\d\d[_-]\d\d/g, "");
  return withoutWords.length < value.length / 2;
}

function entropyOf(value: string): number {
  const counts = new Map<string, number>();
  for (const sign of value) counts.set(sign, (counts.get(sign) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) bits -= (count / value.length) * Math.log2(count / value.length);
  return bits;
}
