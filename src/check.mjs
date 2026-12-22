// Leak check: what a fact may say. Code, comments, internal names, paths, links and secrets never leave.
// Facts are few and code is large, so the facts' word runs are collected first and the code is scanned for them.
import { hasSecret } from "./scan.mjs";

const words = (s) => s.toLowerCase().match(/[\p{L}][\p{L}\p{N}]+/gu) ?? [];
const codeTokens = (s) => s.match(/[A-Za-z_$][\w$]*|\d+|[^\s\w]/g) ?? [];
const runs = (list, n) => { const s = []; for (let i = 0; i + n <= list.length; i++) s.push(list.slice(i, i + n).join(" ")); return s; };
const texts = (f) => [f.area, f.screen, f.statement, ...f.steps, ...f.labels, ...f.values.flatMap((v) => [v.name, v.value])].filter(Boolean);
const unquote = (s) => s.replace(/\\(['"`])/g, "$1").replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, "&").trim();
const NAME = /\b(?:[a-z]+[A-Z]\w*|[a-z]+_[a-z_]+)\b/g;

function index(facts, files, wordingValues) {
  const want8 = new Map(), want6 = new Map(), wantNames = new Set(), wantWords = new Set();
  for (const f of facts) for (const t of texts(f)) {
    for (const r of runs(codeTokens(t), 8)) if (/[(){}=;[\]]/.test(r)) want8.set(r, false);
    const w = words(t); for (const r of runs(w, 6)) want6.set(r, false); for (const x of w) wantWords.add(x);
    for (const x of t.match(NAME) ?? []) wantNames.add(x);
  }
  const ui = new Set(wordingValues), uiWords = new Set(wordingValues.flatMap(words)), ui6 = new Set(), names = new Set(), proper = new Set(), common = new Set(), templates = [];
  const addUi = (s) => { s = unquote(s); if (!s || s.length > 600) return; ui.add(s); const w = words(s); for (const x of w) uiWords.add(x); for (const r of runs(w, 6)) if (want6.has(r)) ui6.add(r); if (s.includes("${") && s.length < 300) templates.push(s); };
  for (const v of wordingValues) for (const r of runs(words(v), 6)) if (want6.has(r)) ui6.add(r);
  for (const text of files.values()) {
    const comments = [];
    const code = text.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|\{\{--[\s\S]*?--\}\}|(^|[^:'"`\\])\/\/[^\n]*/g, (m) => { comments.push(m); return " "; });
    for (const m of code.matchAll(/'((?:[^'\\\n]|\\.)+)'|"((?:[^"\\\n]|\\.)+)"|`((?:[^`\\]|\\.)+)`/g)) addUi(m[1] ?? m[2] ?? m[3]);
    for (const m of code.matchAll(/>([^<>{}]+)[<{]|\}([^<>{}=;()]+)[<{]/g)) { const v = (m[1] ?? m[2]).replace(/\s+/g, " "); if (/\p{L}{2}/u.test(v)) addUi(v); }
    const bare = code.replace(/>([^<>{}]+)(?=[<{])/g, "> ").replace(/\}([^<>{}=;()]+)(?=[<{])/g, "} ");
    if (want8.size) { const tk = codeTokens(bare); for (let i = 0; i + 8 <= tk.length; i++) { const r = tk.slice(i, i + 8).join(" "); if (want8.has(r)) want8.set(r, true); } }
    for (const x of code.match(NAME) ?? []) if (wantNames.has(x)) names.add(x);
    for (const c of comments) {
      const w = words(c); for (let i = 0; i + 6 <= w.length; i++) { const r = w.slice(i, i + 6).join(" "); if (want6.has(r)) want6.set(r, true); }
      // A name is a word capitalised inside a sentence and never written plainly anywhere.
      for (const m of c.matchAll(/(?<=[\p{L}\p{N},;'")]\s+)(\p{Lu}\p{Ll}{3,})/gu)) { const x = m[1].toLowerCase(); if (wantWords.has(x)) proper.add(x); }
      for (const m of c.matchAll(/(?<![\p{L}\p{N}])(\p{Ll}{4,})/gu)) if (wantWords.has(m[1])) common.add(m[1]);
    }
    for (const x of words(code)) if (wantWords.has(x)) common.add(x);
  }
  return { ui, uiWords, ui6, names, templates, copied: (r) => want8.get(r) === true, comment: (r) => want6.get(r) === true, internal: (w) => proper.has(w) && !common.has(w) && !uiWords.has(w) };
}
function leaks(f, ix) {
  const why = new Set();
  for (const t of texts(f)) {
    const known = ix.ui.has(t.trim()), quoted = known ? [] : [...t.matchAll(/["“']([^"”']+)["”']/g)].map((m) => m[1]);
    if (hasSecret(t) || t.includes("[hidden]")) why.add("secret");
    if (/\b[\w.+-]+@[\w-]+\.\w+/.test(t) && !known && !/\b(?:name|you|jane|john|email|user)[\w.+-]*@(?:example|company|domain)\.\w+/i.test(t)) why.add("email");
    if (/https?:\/\/|\b\d{1,3}(?:\.\d{1,3}){3}\b|\b[\w-]+\.(?:internal|local|corp|intranet)\b/i.test(t) && !known) why.add("link or host");
    if (/(?:^|[\s"'(])(?:[\w.-]+\/)+[\w.-]+\.(?:tsx?|jsx?|php|vue|svelte|mjs|rb|py|json|ya?ml|sql)\b|\b[\w-]+\.(?:tsx|jsx|php|vue|svelte|mjs)\b/i.test(t)) why.add("file name");
    if (!known) for (const r of runs(codeTokens(t), 8)) if (/[(){}=;[\]]/.test(r) && ix.copied(r)) { why.add("copied code"); break; }
    for (const r of runs(words(t), 6)) if (ix.comment(r) && !ix.ui6.has(r)) { why.add("copied comment"); break; }
    for (const w of words(t)) if (ix.internal(w)) why.add("internal name");
    if (!known) for (const w of t.match(NAME) ?? []) if (ix.names.has(w) && !ix.uiWords.has(w.toLowerCase()) && !quoted.some((q) => q.includes(w))) why.add("code name");
  }
  return [...why];
}
/** Facts that may leave, and how many may not. Labels that are on no screen, word for word, are dropped from their fact. */
export function gate(facts, files, wordingValues = []) {
  const ix = index(facts, files, wordingValues), out = [], blocked = [];
  const parts = ix.templates.map((t) => t.split(/\$\{[^}]*\}/).map((x) => x.trim()).filter(Boolean)).filter((p) => p.some((x) => x.length > 2));
  const known = new Map(), onScreen = (l) => { if (!known.has(l)) known.set(l, ix.ui.has(l.trim()) || parts.some((p) => p.every((x) => l.includes(x)))); return known.get(l); };
  for (const f of facts) { const why = leaks(f, ix); if (why.length) blocked.push({ id: f.id, why }); else out.push({ ...f, labels: f.labels.filter(onScreen) }); }
  return { out, blocked };
}
