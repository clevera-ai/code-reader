/**
 * The help of a command-line tool is its screen: `tool --help` prints it. So the names in it, such as `TOOL_TOKEN` or
 * `default_branch`, are known to customers, who type them, and may be in a fact. Only texts given to a library that prints
 * help count. Console commands of a web framework don't: those are run by the people who made the app.
 */

const HELP_LIBRARY =
  /["'/](?:spf13\/(?:cobra|pflag)|urfave\/cli|alecthomas\/kong|commander|yargs|@oclif\/core)\b|^\s*(?:import|from)\s+(?:argparse|click|typer)\b|^\s*use\s+clap\b|^\s*require ["']thor["']|^import picocli\b|^\s*desc ["'][\w-][^\n]{0,200}["'],\s*["']/m;

/** `Long: "…"`, `help="…"`, `.description("…")`, `about = "…"`, also through a function: `Long: heredoc.Doc("…")`. */
const HELP_FIELD =
  /\b(?:use|short|long|examples?|usage|usageText|description|help|epilog|about|long_about|desc)\b(?:\s*[:=(]\s*|\s+)(?:[\w.]{1,60}\(\s*)?(?=["'`])/gi;
/**
 * `cmd.Flags().StringVarP(&repo, "repo", "R", "", "Select a repository")`, and in Ruby `desc "add IP", "Block an address"` or
 * `subcommand "ip_blocks", IpBlocks`: the texts are on the same line.
 */
const FLAG_CALL =
  /(?:^[ \t]*(?:desc|subcommand)[ (]|(?:\bFlags\(\)\.\w+|\badd_argument|\bclick\.option|\.option|\.requiredOption)\()/gm;
const QUOTED = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`\n]*`/g;
/** `%s` and `%[1]s` stand for a value, often only for the sign around a name. */
const FILLED_IN = /%(?:\[\d+\])?[sdvq]/g;
const LONGEST_HELP = 30_000;

export interface HelpText {
  texts: string[];
  /** The file without them. */
  rest: string;
}

export function takeHelpText(text: string): HelpText {
  if (!HELP_LIBRARY.test(text)) return { texts: [], rest: text };
  const spans = [...helpFields(text), ...flagTexts(text)].sort(([one], [other]) => one - other);
  const texts: string[] = [];
  const rest: string[] = [];
  let position = 0;
  for (const [start, end] of spans) {
    if (start < position) continue;
    texts.push(text.slice(start, end).replace(FILLED_IN, " "));
    rest.push(text.slice(position, start));
    position = end;
  }
  rest.push(text.slice(position));
  return { texts, rest: rest.join("") };
}

/** Start and end of each text, without its quotes. */
type Span = [start: number, end: number];

function helpFields(text: string): Span[] {
  const spans: Span[] = [];
  for (const match of text.matchAll(HELP_FIELD)) {
    const opening = match.index + match[0].length;
    const quote = text.startsWith('"""', opening) ? '"""' : text[opening]!;
    const start = opening + quote.length;
    const end = closingQuote(text, start, quote);
    if (end > start) spans.push([start, end]);
  }
  return spans;
}

function closingQuote(text: string, start: number, quote: string): number {
  const goesOverLines = quote === "`" || quote === '"""';
  const limit = Math.min(text.length, start + LONGEST_HELP);
  for (let index = start; index < limit; index++) {
    if (text.startsWith(quote, index)) return index;
    if (text[index] === "\n" && !goesOverLines) return -1;
    if (text[index] === "\\" && quote !== "`") index++;
  }
  return -1;
}

function flagTexts(text: string): Span[] {
  const spans: Span[] = [];
  for (const match of text.matchAll(FLAG_CALL)) {
    const start = match.index + match[0].length;
    const lineEnd = text.indexOf("\n", start);
    const line = text.slice(start, lineEnd < 0 ? text.length : lineEnd);
    for (const quoted of line.matchAll(QUOTED)) {
      const from = start + quoted.index + 1;
      spans.push([from, from + quoted[0].length - 2]);
    }
  }
  return spans;
}
