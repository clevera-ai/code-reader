// Which files a model may read, and how they are grouped. Order: hard deny, then allow-list. Everything else is left out.
import path from "node:path";

const DENY = [
  /(^|\/)\.[^/]+/, /\.(pem|key|p12|pfx|crt|cer|jks|keystore|tfstate|tfvars|sql|dump|bak|sqlite|csv|lock|map|snap|min\.js|d\.ts)$/i,
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|composer\.lock)$/,
  /(^|\/)(node_modules|vendor|dist|build|public|coverage|generated|storage|wayfinder|actions-generated)\//,
  /(^|\/)(terraform|infra|deploy|ansible|k8s|helm|scripts|bin|releases|manifest|docs|prompts|examples?|harness)\//i,
  /(^|\/)(tests?|__tests__|__mocks__|__harness__|fixtures|seeders|factories|e2e|cypress|storybook)\//i, /\.(test|spec|stories|config)\.[cm]?[jt]sx?$/,
  /(^|\/)(AGENTS|CLAUDE|GEMINI|README|CHANGELOG|CONTRIBUTING)(\.[a-z]+)?$/i, /(^|\/)config\/.*\.php$/,
];
const ALLOW = [
  /(^|\/)(lang|locales?|i18n|translations|messages)\/.*\.(json|php|ts|js|ya?ml)$/i, /(^|\/)config\/.*\.(json|ts|js)$/i,
  /(^|\/)routes\/.*\.(php|ts|js|rb)$/i, /(^|\/)config\/routes\.rb$/,
  /(^|\/)app\/(Http\/(Controllers|Requests)|Policies|Rules|Enums|Notifications|Livewire|Filament)\/.*\.php$/, /\.blade\.php$/,
  /\.(tsx|jsx|vue|svelte|erb|haml)$/, /(^|\/)(src|resources\/js|app|pages|components|lib|features|client|web|frontend)\/.*\.(ts|js|mjs)$/,
];
const LOCALE = /(^|\/)(lang|locales?|i18n|translations|messages)\//i;
export const denied = (p) => DENY.some((re) => re.test(p)) || !ALLOW.some((re) => re.test(p));
export const tokens = (s) => Math.ceil(s.length / 3.2);

const flat = (o, pre, out) => { for (const [k, v] of Object.entries(o)) typeof v === "string" ? out.set(pre + k, v) : v && typeof v === "object" && flat(v, `${pre}${k}.`, out); return out; };
/** Source-language wording by key, taken out of the files to read; other languages are left out. */
export function wording(files) {
  const words = new Map();
  for (const [p, t] of files) {
    if (!LOCALE.test(p) || !p.endsWith(".json")) continue;
    if (/(^|[/_.-])en([_-][a-z]{2})?([/_.-]|$)/i.test(p)) { try { flat(JSON.parse(t), "", words); } catch { /* not JSON: nothing to take */ } }
    files.delete(p);
  }
  for (const p of [...files.keys()]) if (LOCALE.test(p) && /(^|\/)(lang|locales?|translations|messages)\/[a-z]{2}([_-][a-z]{2,4})?[/.]/i.test(p) && !/\/en([_-][a-z]{2})?[/.]/i.test(p)) files.delete(p);
  return words;
}
const wordingFor = (texts, words) => { const out = new Map(); for (const t of texts) for (const m of t.matchAll(/\b(?:t|__|trans|\$t|i18n\.t)\(\s*['"]([^'"\n]{1,160})['"]/g)) { const v = words.get(m[1]); if (v && v !== m[1]) out.set(m[1], v); } return out; };

function graphOf(files) {
  const g = new Map(), exts = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".vue", ".svelte", ".json", "/index.ts", "/index.tsx", "/index.js"];
  const hit = (b) => exts.map((e) => b + e).find((c) => files.has(c));
  const roots = new Set(["", "src/", "resources/js/", "app/"]);
  for (const p of files.keys()) for (const m of p.matchAll(/(?:^|\/)(?:src|resources\/js)\//g)) roots.add(p.slice(0, m.index + m[0].length));
  for (const [p, t] of files) {
    const out = new Set();
    for (const m of t.matchAll(/(?:from\s+|import\s*\(?\s*)['"]([^'"\n]+)['"]/g)) {
      const s = m[1];
      const f = s.startsWith(".") ? hit(path.posix.join(path.posix.dirname(p), s)) : /^[@~]\//.test(s) ? [...roots].map((r) => hit(r + s.slice(2))).find(Boolean) : null;
      if (f && f !== p) out.add(f);
    }
    if (p.endsWith(".php")) for (const m of t.matchAll(/^use App\\([\w\\]+)/gm)) { const f = `app/${m[1].replaceAll("\\", "/")}.php`; if (files.has(f)) out.add(f); }
    g.set(p, out);
  }
  // A controller belongs with the page it renders.
  const pages = new Map([...files.keys()].filter((p) => /pages\//i.test(p)).map((p) => [p.replace(/^.*?pages\//i, "").replace(/\.\w+$/, "").toLowerCase(), p]));
  for (const [p, t] of files) if (p.endsWith(".php")) for (const m of t.matchAll(/Inertia::render\(\s*['"]([^'"]+)['"]/g)) { const page = pages.get(m[1].toLowerCase()); if (page) g.get(page).add(p); }
  return g;
}
export const isScreen = (p) => /\.(tsx|jsx|vue|svelte|js|erb|haml|blade\.php)$/.test(p) && /(^|\/)(pages?|views|screens|routes)\//i.test(p) && !/(^|\/)(components|partials|ui|_[^/]+)\//i.test(p.replace(/^.*?(pages?|views|screens|routes)\//i, ""));

/** `plan`: { shared: [paths], skip: [prefixes] } from the planner. Returns shared files and one unit per screen, plus the rest by folder. */
export function units(files, plan, { maxShared = 30_000, maxUnit = 60_000 } = {}) {
  const off = (p) => plan.skip.some((s) => p === s || p.startsWith(s.endsWith("/") ? s : `${s}/`));
  const live = new Map([...files].filter(([p]) => !off(p))), g = graphOf(live), importers = new Map(), size = (p) => tokens(live.get(p));
  for (const deps of g.values()) for (const d of deps) importers.set(d, (importers.get(d) ?? 0) + 1);
  const screens = [...live.keys()].filter(isScreen).sort(), shared = []; let used = 0;
  const rank = (p) => (/config\/.*(flag|feature|copy|nav|plan|permission)/i.test(p) ? 1000 : 0) + (/(^|\/)(App|routes?|navigation|nav|sidebar)\.\w+$/i.test(p) ? 800 : 0) + Math.min(importers.get(p) ?? 0, 200);
  const want = [...plan.shared.filter((p) => live.has(p)), ...[...live.keys()].filter((p) => !isScreen(p) && !p.endsWith(".php") && !/components\/ui\//.test(p)).sort((a, b) => rank(b) - rank(a) || a.localeCompare(b))];
  for (const p of new Set(want)) { if (isScreen(p) || used + size(p) > maxShared) continue; shared.push(p); used += size(p); }
  shared.sort(); const inShared = new Set(shared), covered = new Set(shared), list = [{ id: "(shared shell)", files: [] }];
  for (const s of screens) {
    const seen = new Set([s]); let t = size(s);
    for (const q = [...(g.get(s) ?? [])]; q.length; ) { const d = q.shift(); if (seen.has(d) || inShared.has(d) || isScreen(d) || (importers.get(d) ?? 0) > 8 || t + size(d) > maxUnit) continue; seen.add(d); t += size(d); q.push(...g.get(d)); }
    list.push({ id: s, files: [...seen] }); for (const f of seen) covered.add(f);
  }
  let group = null;
  for (const p of [...live.keys()].filter((x) => !covered.has(x) && size(x) > 60 && !/components\/ui\//.test(x) && size(x) <= maxUnit * 2).sort()) {
    const dir = path.posix.dirname(p);
    if (!group || group.t + size(p) > 40_000 || (group.dir !== dir && group.t > 15_000)) { group = { id: `(files) ${p}`, files: [], t: 0, dir }; list.push(group); }
    group.files.push(p); group.t += size(p);
  }
  return { shared, units: list.map(({ id, files: f }) => ({ id, files: f })) };
}
export const block = (files, paths, words) => { const w = wordingFor(paths.map((p) => files.get(p)), words); return paths.map((p) => `<file path="${p}">\n${files.get(p)}\n</file>`).join("\n") + (w.size ? `\n<wording>\n${[...w].map(([k, v]) => `${k} = ${v}`).join("\n")}\n</wording>` : ""); };
