/**
 * How much of a model's attention a text takes. An estimate that errs on the high side, so that a unit never turns out
 * larger than a model accepts.
 */

/** Measured on source code: a token covers a little over three plain letters or signs. */
const PLAIN_CHARACTERS_PER_TOKEN = 3.2;
/** Letters outside the plain Latin alphabet, such as Chinese or Cyrillic, take about a token each. */
const OTHER_CHARACTERS_PER_TOKEN = 1.1;
const LAST_PLAIN_CHARACTER = 0x24f;

export function tokensOf(text: string): number {
  let others = 0;
  for (let index = 0; index < text.length; index++) {
    if (text.charCodeAt(index) > LAST_PLAIN_CHARACTER) others++;
  }
  const plain = text.length - others;
  return Math.ceil(plain / PLAIN_CHARACTERS_PER_TOKEN + others / OTHER_CHARACTERS_PER_TOKEN);
}
