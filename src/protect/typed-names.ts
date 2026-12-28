/**
 * Names in the code that customers type into their own pages, so they may be in a fact: a WordPress plugin registers a
 * shortcode such as `[booking_form]` for nothing else. Only the shortcodes themselves count, and what they can be given.
 */

/** `add_shortcode( 'booking_form', …`, or with the name in a constant of the same file: `self::TAG`. */
const REGISTERED =
  /\badd_shortcode\(\s*(?:(['"])([\w-]{1,80})\1|(?:(?:self|static|[A-Z]\w{0,80})::)?([A-Z_]\w{0,80}))\s*,/g;
/** `$atts = shortcode_atts(`: what a shortcode was given, in this variable from now on. */
const GIVEN = /(\$\w{1,80})\s*=\s*shortcode_atts\(/g;

export function namesCustomersType(text: string): string[] {
  if (!text.includes("add_shortcode")) return [];
  const names = [...text.matchAll(REGISTERED)].flatMap(
    ([, , name, constant]) => name ?? valueOf(constant!, text),
  );
  if (names.length === 0) return [];
  const variables = [...text.matchAll(GIVEN)].map(([, variable]) => variable!);
  const read = variables.flatMap((variable) =>
    [...text.matchAll(new RegExp(`\\${variable}\\[\\s*(['"])(\\w{1,80})\\1\\s*\\]`, "g"))].map(
      ([, , key]) => key!,
    ),
  );
  return [...new Set([...names, ...read])];
}

function valueOf(constant: string, text: string): string[] {
  const value = new RegExp(`\\bconst\\s+${constant}\\s*=\\s*(['"])([\\w-]{1,80})\\1`).exec(text)?.[2];
  return value === undefined ? [] : [value];
}
