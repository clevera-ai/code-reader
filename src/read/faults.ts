/**
 * What is wrong with the text of a fact, seen without the code: too long, a placeholder nobody filled in, a piece of JSON, a
 * sentence about itself. Whoever wrote it is told and writes it again; nothing is ever cut off in the middle.
 */
import type { Fact } from "../types.ts";

/** Clevera's limits: characters of a text, and entries of a list. */
const CHARACTERS = {
  area: 80,
  screen: 80,
  route: 160,
  statement: 400,
  steps: 240,
  labels: 120,
  roles: 80,
  plans: 80,
  needs: 120,
  valueName: 60,
  value: 120,
};
const ENTRIES = { steps: 12, labels: 20, values: 20, roles: 10, plans: 10, needs: 6 };
type List = "steps" | "labels" | "roles" | "plans" | "needs";
const LISTS: List[] = ["steps", "labels", "roles", "plans", "needs"];

/** `{0}`, `{{count}}`, `${name}`, `%s`, `%{count}`; but not `/clients/{id}`, which is how an address is written. */
const PLACEHOLDER =
  /\{\{.*?\}\}|\$\{|%\{\w+\}|%(?:\d\$)?[sd]\b|%\(\w+\)|(?<![/\w{}-])\{\w*\}(?![/\w{}-])|<%|%>/;
/** Quotes and brackets as only JSON has them. */
const JSON_PIECE = /[\]}]\s*,\s*["[{]|"[a-z_]+"\s*:\s*["[{]|[\]}],$|"[\]}]$|^[[{]\s*["{]/;
const FIELD_NAME = /^"?(?:statement|steps|labels|values|roles|plans|needs|available|gate|files)"?:?$/;
/** Facts are always in English, and these words only come up when one speaks about its source and not about the app. */
const ABOUT_ITSELF =
  /\b(?:not|isn't|aren't) (?:\w+ )?(?:documented|specified|described|stated|shown|given|determined|defined) (?:here|in (?:the|these|this) (?:code|files?|facts?|source))\b|\b(?:this|the) (?:fact|source code|provided (?:code|files?))\b/i;

/** It points at something that a customer has to type or find, and keeps its name to itself. */
const UNNAMED =
  /\b(?:turn(?:ed)? (?:on|off)|enabled?|disabled?|switch(?:ed)? (?:on|off)|chang(?:e|ed)|set)\b[^.;,]{0,40}\b(?:its|their|the (?:relevant|corresponding|matching|appropriate)) (?:setting|option|flag|variable)s?\b/i;
/** Files on the server, which look like a page of the app when they are called this. */
const ON_THE_SERVER = /\b(?:server|environment) (?:settings?|configuration|variables?)\b/i;
/** Names of keys as editors have them in their code. */
const KEY_IN_CODE = /\bMod[-+]\S/;

/** In words for the reader; empty when all is well. */
export function faultsIn(fact: Fact): string[] {
  return [...tooLongIn(fact), ...brokenIn(fact)];
}

function tooLongIn(fact: Fact): string[] {
  const faults: string[] = [];
  const check = (what: string, text: string, most: number) => {
    if (text.length > most)
      faults.push(
        `${what} has ${text.length} characters and may have ${most}: say it shorter, or in several entries.`,
      );
  };
  check("The statement", fact.statement, CHARACTERS.statement);
  for (const list of LISTS) {
    for (const [index, text] of fact[list].entries())
      check(`Entry ${index + 1} of "${list}"`, text, CHARACTERS[list]);
  }
  for (const { name, value } of fact.values) {
    check(`The name ${JSON.stringify(name)} under "values"`, name, CHARACTERS.valueName);
    check(`The value of ${JSON.stringify(name)}`, value, CHARACTERS.value);
  }
  for (const list of [...LISTS, "values"] as const) {
    if (fact[list].length > ENTRIES[list])
      faults.push(`"${list}" has ${fact[list].length} entries and may have ${ENTRIES[list]}.`);
  }
  return faults;
}

function brokenIn(fact: Fact): string[] {
  const { statement, labels, steps, needs, values } = fact;
  const texts = [statement, ...steps, ...needs, ...values.flatMap(({ name, value }) => [name, value])];
  const faults: string[] = [];
  for (const text of texts) {
    const quoted = JSON.stringify(text);
    if (PLACEHOLDER.test(text))
      faults.push(`${quoted} has a placeholder: write what a customer sees there, such as "[number]".`);
    else if (JSON_PIECE.test(text) || FIELD_NAME.test(text))
      faults.push(`${quoted} has pieces of JSON in it.`);
    if (UNNAMED.test(text))
      faults.push(
        `${quoted} doesn't name the setting it speaks of: use its name on screen, or leave the fact out when it has none.`,
      );
    if (ON_THE_SERVER.test(text) && !labels.some((label) => /server|environment/i.test(label)))
      faults.push(
        `${quoted} sends a customer to a page that isn't there: say that whoever runs the server has it switched on or set, or leave the fact out when that is all it tells.`,
      );
    if (KEY_IN_CODE.test(text)) faults.push(`${quoted} names a key as code does: write Ctrl or Cmd for Mod.`);
    if (ABOUT_ITSELF.test(text))
      faults.push(`${quoted} speaks about its source: leave out what you could not find out.`);
  }
  if (/(?:…|\.\.\.|:)$/.test(statement)) faults.push("The statement ends in the middle: finish it.");
  if (fact.kind === "message" && !namesMessage(fact))
    faults.push("The statement doesn't say which message it is about: quote the words a customer sees.");
  if (fact.kind === "task" && steps.length === 0) faults.push("A task needs its steps.");
  if (fact.kind === "task" && onlyRepeatsItsGoal(fact))
    faults.push(
      "The step only says the goal again: say what to click, press, type or call, by the name it has, or leave the fact out.",
    );
  return faults;
}

/** What somebody does with a hand, or a name, an address or a call that they can copy. */
const A_WAY_TO_DO_IT =
  /\b(?:choose|select|pick|click|double-click|right-click|tap|press|hold|hover|turn|switch|check|clear|drag|drop|swipe|scroll|type|enter|paste|search|call|run|send|visit|go to)\b|\bopen\b.*\blink\b|["“”`/=()<>]/i;
const NAME_IN_CODE = /\b[a-z]+[A-Z]/;

/** "Embed a booking page", and as its only step "Place the booking page in your page". */
function onlyRepeatsItsGoal({ steps, labels }: Fact): boolean {
  const [step = "", ...others] = steps;
  if (others.length > 0 || step === "") return false;
  if (A_WAY_TO_DO_IT.test(step) || NAME_IN_CODE.test(step)) return false;
  return !labels.some((label) => step.includes(label));
}

/** Some words of the message, in quotes or as one of the labels says them. */
function namesMessage({ statement, labels }: Fact): boolean {
  const said = statement.toLowerCase();
  return (
    /["“”«»„]/.test(statement) ||
    labels.some((label) => said.includes(label.toLowerCase().replace(/[.!]+$/, "")))
  );
}

/** For a text that stayed too long: whole entries are left out. Null when the fact makes no sense without. */
export function withinLimits(fact: Fact): Fact | null {
  const isShort = (list: List) => fact[list].every((text) => text.length <= CHARACTERS[list]);
  if (fact.statement.length > CHARACTERS.statement) return null;
  if (!isShort("steps") || fact.steps.length > ENTRIES.steps) return null;
  const kept = (list: List) =>
    fact[list].filter((text) => text.length <= CHARACTERS[list]).slice(0, ENTRIES[list]);
  return {
    ...fact,
    area: fact.area.length > CHARACTERS.area ? "" : fact.area,
    screen: fact.screen.length > CHARACTERS.screen ? "" : fact.screen,
    route: fact.route.length > CHARACTERS.route ? "" : fact.route,
    labels: kept("labels").filter((label) => !PLACEHOLDER.test(label)),
    roles: kept("roles"),
    plans: kept("plans"),
    needs: kept("needs"),
    values: fact.values
      .filter(({ name, value }) => name.length <= CHARACTERS.valueName && value.length <= CHARACTERS.value)
      .slice(0, ENTRIES.values),
  };
}
