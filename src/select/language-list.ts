/**
 * The kinds of source file this reader knows, as a plain list. Add a language here and it is read with its own rules;
 * `languages.ts` looks things up in it.
 */

export interface CommentStyle {
  /** What starts a comment that runs to the end of the line. */
  line: string[];
  /** What starts and ends a longer comment. */
  block: [start: string, end: string][];
}

export interface Language {
  name: string;
  extensions: string[];
  comments: CommentStyle;
  /**
   * `screen`: the file is mostly what a person sees. `mixed`: code with screens inside, such as JSX.
   * `settings`: values without code. `code`: everything else.
   */
  kind: "screen" | "mixed" | "code" | "settings";
}

const SLASHES: CommentStyle = { line: ["//"], block: [["/*", "*/"]] };
const HASH: CommentStyle = { line: ["#"], block: [] };
const HTML: CommentStyle = { line: [], block: [["<!--", "-->"]] };
const DASHES: CommentStyle = { line: ["--"], block: [["/*", "*/"]] };
const SEMICOLON: CommentStyle = { line: [";"], block: [] };
const PERCENT: CommentStyle = { line: ["%"], block: [] };

/** A page template: HTML with the comments of the template language and of the script inside it. */
function template(...block: [string, string][]): CommentStyle {
  return { line: ["//"], block: [["<!--", "-->"], ["/*", "*/"], ...block] };
}

export const LANGUAGES: Language[] = [
  // Web
  { name: "TypeScript", extensions: ["ts", "mts", "cts"], comments: SLASHES, kind: "code" },
  { name: "TypeScript", extensions: ["tsx"], comments: SLASHES, kind: "mixed" },
  {
    name: "JavaScript",
    extensions: ["js", "mjs", "cjs", "jsx", "gjs", "gts"],
    comments: SLASHES,
    kind: "mixed",
  },
  { name: "Vue", extensions: ["vue"], comments: template(), kind: "screen" },
  { name: "Svelte", extensions: ["svelte"], comments: template(), kind: "screen" },
  { name: "Astro", extensions: ["astro"], comments: template(), kind: "screen" },
  { name: "Marko", extensions: ["marko"], comments: template(), kind: "screen" },
  {
    name: "HTML",
    extensions: ["html", "htm", "xhtml", "mjml"],
    comments: template(["{#", "#}"], ["{{/*", "*/}}"]),
    kind: "screen",
  },
  { name: "GraphQL", extensions: ["graphql", "graphqls", "gql"], comments: HASH, kind: "code" },
  {
    name: "CoffeeScript",
    extensions: ["coffee"],
    comments: { line: ["#"], block: [["###", "###"]] },
    kind: "code",
  },
  { name: "Elm", extensions: ["elm"], comments: { line: ["--"], block: [["{-", "-}"]] }, kind: "code" },

  // Page templates of server languages
  { name: "Blade", extensions: ["blade.php"], comments: template(["{{--", "--}}"]), kind: "screen" },
  {
    name: "ERB",
    extensions: ["erb", "ejs", "eex", "heex", "leex"],
    comments: template(["<%#", "%>"], ["<%!--", "--%>"]),
    kind: "screen",
  },
  { name: "Haml", extensions: ["haml"], comments: { line: ["-#"], block: [] }, kind: "screen" },
  { name: "Slim", extensions: ["slim"], comments: { line: ["/"], block: [] }, kind: "screen" },
  { name: "Pug", extensions: ["pug", "jade"], comments: { line: ["//"], block: [] }, kind: "screen" },
  { name: "Twig", extensions: ["twig", "njk"], comments: template(["{#", "#}"]), kind: "screen" },
  { name: "Jinja", extensions: ["jinja", "jinja2", "j2"], comments: template(["{#", "#}"]), kind: "screen" },
  {
    name: "Liquid",
    extensions: ["liquid"],
    comments: template(["{% comment %}", "{% endcomment %}"]),
    kind: "screen",
  },
  {
    name: "Handlebars",
    extensions: ["hbs", "handlebars", "mustache"],
    comments: template(["{{!--", "--}}"], ["{{!", "}}"]),
    kind: "screen",
  },
  {
    name: "Go templates",
    extensions: ["tmpl", "gohtml", "templ"],
    comments: template(["{{/*", "*/}}"]),
    kind: "screen",
  },
  {
    name: "Razor",
    extensions: ["cshtml", "razor", "vbhtml"],
    comments: template(["@*", "*@"]),
    kind: "screen",
  },
  {
    name: "JSP",
    extensions: ["jsp", "jspx", "tag", "gsp"],
    comments: template(["<%--", "--%>"]),
    kind: "screen",
  },
  {
    name: "ASP.NET pages",
    extensions: ["aspx", "ascx", "master"],
    comments: template(["<%--", "--%>"]),
    kind: "screen",
  },
  {
    name: "FreeMarker",
    extensions: ["ftl", "ftlh", "vm"],
    comments: template(["<#--", "-->"]),
    kind: "screen",
  },
  { name: "Smarty", extensions: ["tpl", "phtml", "latte"], comments: template(["{*", "*}"]), kind: "screen" },

  // Servers, tools and desktop
  {
    name: "PHP",
    extensions: ["php", "inc", "module"],
    comments: { line: ["//", "#"], block: [["/*", "*/"]] },
    kind: "mixed",
  },
  {
    name: "Python",
    extensions: ["py", "pyi", "pyx"],
    comments: {
      line: ["#"],
      block: [
        ['"""', '"""'],
        ["'''", "'''"],
      ],
    },
    kind: "code",
  },
  {
    name: "Ruby",
    extensions: ["rb", "rake", "ru"],
    comments: { line: ["#"], block: [["\n=begin", "\n=end"]] },
    kind: "code",
  },
  { name: "Go", extensions: ["go"], comments: SLASHES, kind: "code" },
  { name: "Java", extensions: ["java"], comments: SLASHES, kind: "code" },
  { name: "Kotlin", extensions: ["kt", "kts"], comments: SLASHES, kind: "code" },
  { name: "Scala", extensions: ["scala", "sc"], comments: SLASHES, kind: "code" },
  { name: "Groovy", extensions: ["groovy"], comments: SLASHES, kind: "code" },
  { name: "Clojure", extensions: ["clj", "cljs", "cljc"], comments: SEMICOLON, kind: "code" },
  { name: "C#", extensions: ["cs"], comments: SLASHES, kind: "code" },
  { name: "F#", extensions: ["fs", "fsx"], comments: { line: ["//"], block: [["(*", "*)"]] }, kind: "code" },
  {
    name: "Visual Basic",
    extensions: ["vb", "bas", "frm"],
    comments: { line: ["'"], block: [] },
    kind: "code",
  },
  { name: "Rust", extensions: ["rs"], comments: SLASHES, kind: "code" },
  {
    name: "Elixir",
    extensions: ["ex", "exs"],
    comments: { line: ["#"], block: [['"""', '"""']] },
    kind: "code",
  },
  { name: "Erlang", extensions: ["erl", "hrl"], comments: PERCENT, kind: "code" },
  { name: "Haskell", extensions: ["hs"], comments: { line: ["--"], block: [["{-", "-}"]] }, kind: "code" },
  {
    name: "C and C++",
    extensions: ["c", "cc", "cpp", "cxx", "h", "hh", "hpp", "hxx"],
    comments: SLASHES,
    kind: "code",
  },
  { name: "Lua", extensions: ["lua"], comments: { line: ["--"], block: [["--[[", "]]"]] }, kind: "code" },
  { name: "Perl", extensions: ["pl", "pm"], comments: HASH, kind: "code" },
  { name: "R", extensions: ["r"], comments: HASH, kind: "code" },
  { name: "Julia", extensions: ["jl"], comments: { line: ["#"], block: [["#=", "=#"]] }, kind: "code" },
  { name: "Crystal", extensions: ["cr"], comments: HASH, kind: "code" },
  { name: "Zig", extensions: ["zig"], comments: SLASHES, kind: "code" },
  {
    name: "Pascal",
    extensions: ["pas", "dpr"],
    comments: {
      line: ["//"],
      block: [
        ["{", "}"],
        ["(*", "*)"],
      ],
    },
    kind: "code",
  },
  { name: "Delphi forms", extensions: ["dfm", "lfm"], comments: SLASHES, kind: "screen" },
  { name: "COBOL", extensions: ["cbl", "cob"], comments: { line: ["*>"], block: [] }, kind: "code" },
  { name: "Apex", extensions: ["cls", "trigger"], comments: SLASHES, kind: "code" },
  { name: "ABAP", extensions: ["abap"], comments: { line: ['"'], block: [] }, kind: "code" },
  { name: "Solidity", extensions: ["sol"], comments: SLASHES, kind: "code" },
  { name: "Protocol Buffers", extensions: ["proto"], comments: SLASHES, kind: "code" },
  { name: "Prisma", extensions: ["prisma"], comments: SLASHES, kind: "code" },

  // Phones and desktop screens
  { name: "Swift", extensions: ["swift"], comments: SLASHES, kind: "code" },
  { name: "Objective-C", extensions: ["m", "mm"], comments: SLASHES, kind: "code" },
  { name: "Interface Builder", extensions: ["storyboard", "xib"], comments: HTML, kind: "screen" },
  { name: "Dart", extensions: ["dart"], comments: SLASHES, kind: "code" },
  { name: "XAML", extensions: ["xaml", "axaml"], comments: HTML, kind: "screen" },
  { name: "QML", extensions: ["qml"], comments: SLASHES, kind: "screen" },
  { name: "Qt and GTK screens", extensions: ["ui", "glade", "blp"], comments: HTML, kind: "screen" },

  // Known, but always left out: see left-out.ts
  { name: "SQL", extensions: ["sql"], comments: DASHES, kind: "code" },
  { name: "Shell", extensions: ["sh", "bash", "zsh", "fish"], comments: HASH, kind: "code" },
  {
    name: "PowerShell",
    extensions: ["ps1", "psm1"],
    comments: { line: ["#"], block: [["<#", "#>"]] },
    kind: "code",
  },

  // Values without code: limits, plans and feature switches often live here
  { name: "JSON", extensions: ["json", "json5", "jsonc"], comments: SLASHES, kind: "settings" },
  { name: "YAML", extensions: ["yml", "yaml"], comments: HASH, kind: "settings" },
  { name: "TOML", extensions: ["toml"], comments: HASH, kind: "settings" },
  { name: "XML", extensions: ["xml", "plist"], comments: HTML, kind: "settings" },
  {
    name: "Properties",
    extensions: ["properties", "ini", "conf", "cfg"],
    comments: { line: ["#", ";"], block: [] },
    kind: "settings",
  },
];
