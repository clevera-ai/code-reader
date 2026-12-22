// Secrets are hidden before any model call; the rest of the file is still read. Only counts leave this module.
const HIDE = "[hidden]";
const RULES = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|(?=[`"'])|$)/g, /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b/g, /\bxox[abeoprs]-[A-Za-z0-9-]{10,}|hooks\.slack\.com\/services\/[A-Za-z0-9/]+/g,
  /\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}/g, /\bsk-[A-Za-z0-9_-]{20,}/g, /\bAIza[0-9A-Za-z_-]{35}\b/g, /\bSG\.[\w-]{16,}\.[\w-]{16,}/g, /\bnpm_[A-Za-z0-9]{36}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"]+:[^\s:/@'"]{3,}@/gi, /\bBearer\s+[A-Za-z0-9._~+/-]{20,}/g,
];
const ASSIGN = /((?:pass(?:word|wd|phrase)?|secret|token|api[_-]?key|private[_-]?key|totp\w*|client[_-]?secret|credentials?)["']?\s*(?::\s*\w+\s*=|:|=>|=)\s*["'`])([^"'`\s]{6,})(["'`])/gi;
const entropy = (s) => { const c = {}; for (const x of s) c[x] = (c[x] ?? 0) + 1; return -Object.values(c).reduce((a, n) => a + (n / s.length) * Math.log2(n / s.length), 0); };

export function hide(text) {
  let n = 0; const one = () => { n++; return HIDE; };
  for (const re of RULES) text = text.replace(re, one);
  text = text.replace(ASSIGN, (m, a, v, z) => (/\d|[^\w.-]/.test(v) || (/^[a-z]+$/i.test(v) && /pass/i.test(a)) ? (n++, a + HIDE + z) : m));
  text = text.replace(/(["'`])([A-Za-z0-9+/=_-]{24,})\1/g, (m, q, v) => (entropy(v) > 4.2 && /\d/.test(v) && /[A-Za-z]/.test(v) ? (n++, q + HIDE + q) : m));
  return { text, hidden: n };
}
export const hasSecret = (t) => RULES.some((re) => { re.lastIndex = 0; const h = re.test(t); re.lastIndex = 0; return h; });
export function hideAll(files) { let n = 0; for (const [p, t] of files) { const r = hide(t); if (r.hidden) { files.set(p, r.text); n += r.hidden; } } return n; }
