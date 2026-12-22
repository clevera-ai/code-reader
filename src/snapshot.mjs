// One commit as an archive, read as a stream in memory. Files nobody selected are never held; nothing is installed or run.
import { createHash } from "node:crypto";
import { createGunzip } from "node:zlib";
import { Readable } from "node:stream";
import { spawn } from "node:child_process";
import { denied } from "./select.mjs";

const MAX_TOTAL = 6e9, MAX_KEPT = 400e6, MAX_FILE = 600_000, MAX_FILES = 400_000;
export const sha = (s) => createHash("sha256").update(s).digest("hex");
export class ReaderError extends Error { constructor(code) { super(code); this.code = code; } }

/** Reads a tar stream. Links and unsafe paths are skipped, never followed; `strip` drops GitHub's top folder. */
export async function readTar(stream, { strip = false } = {}) {
  const files = new Map(); let total = 0, kept = 0, count = 0, skipped = 0, buf = Buffer.alloc(0), longPath = null, ended = false;
  const it = stream[Symbol.asyncIterator]();
  const fill = async (n) => { const parts = [buf]; let have = buf.length; while (have < n) { const { value, done } = await it.next(); if (done) throw new ReaderError("fetch_refused"); parts.push(value); have += value.length; total += value.length; if (total > MAX_TOTAL) throw new ReaderError("too_large"); } buf = Buffer.concat(parts, have); };
  const take = async (n) => { if (buf.length < n) await fill(n); const out = buf.subarray(0, n); buf = buf.subarray(n); return out; };
  const skip = async (n) => { while (n > buf.length) { n -= buf.length; buf = Buffer.alloc(0); await fill(1); } buf = buf.subarray(n); };
  while (!ended) {
    const h = await take(512);
    if (h.every((b) => b === 0)) { ended = true; break; }
    const str = (a, n) => h.subarray(a, a + n).toString("utf8").replace(/\0.*$/s, "");
    const sizeText = str(124, 12).trim(), type = str(156, 1) || "0", prefix = str(345, 155);
    if (!/^[0-7]+$/.test(sizeText)) throw new ReaderError("fetch_refused");
    const size = parseInt(sizeText, 8), padded = Math.ceil(size / 512) * 512;
    if (type === "x" || type === "L") {
      if (size > 65_536) throw new ReaderError("fetch_refused");
      const t = (await take(padded)).subarray(0, size).toString("utf8");
      longPath = type === "L" ? t.replace(/\0.*$/s, "") : /\d+ path=([^\n]+)\n/.exec(t)?.[1] ?? longPath; continue;
    }
    let name = longPath ?? (prefix ? `${prefix}/` : "") + str(0, 100); longPath = null;
    if (type !== "0") { await skip(padded); if (type !== "5" && type !== "g") skipped++; continue; }
    if (++count > MAX_FILES) throw new ReaderError("too_large");
    const unsafe = name.startsWith("/") || /[\\\0]/.test(name) || name.split("/").includes("..");
    if (strip) name = name.slice(name.indexOf("/") + 1);
    if (unsafe || !name || size > MAX_FILE || denied(name)) { skipped++; await skip(padded); continue; }
    const body = (await take(padded)).subarray(0, size);
    if (body.subarray(0, 8000).includes(0)) { skipped++; continue; }
    if ((kept += size) > MAX_KEPT) throw new ReaderError("too_large");
    files.set(name, body.toString("utf8"));
  }
  return { files, total: count, skipped };
}

/** The id of the commit's file tree: the key to the notes (seal.mjs). */
export async function treeOf(repoId, commit, token) {
  if (!/^\d+$/.test(repoId) || !/^[0-9a-f]{40}$/.test(commit)) throw new ReaderError("bad_input");
  const r = await fetch(`https://api.github.com/repositories/${repoId}/git/commits/${commit}`, { redirect: "error", headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "clevera-code-reader", "x-github-api-version": "2022-11-28" }, signal: AbortSignal.timeout(60_000) }).catch(() => null);
  const sha = r?.ok ? (await r.json()).tree?.sha : null;
  if (!/^[0-9a-f]{40,64}$/.test(sha ?? "")) throw new ReaderError("fetch_refused");
  return sha;
}
/** GitHub's archive of one commit. The token goes to api.github.com only; the redirect gets none. */
export async function fromGitHub(repoId, commit, token) {
  if (!/^\d+$/.test(repoId) || !/^[0-9a-f]{40}$/.test(commit)) throw new ReaderError("bad_input");
  const r = await fetch(`https://api.github.com/repositories/${repoId}/tarball/${commit}`, { redirect: "manual", headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), accept: "application/vnd.github+json", "user-agent": "clevera-code-reader", "x-github-api-version": "2022-11-28" }, signal: AbortSignal.timeout(60_000) });
  const to = r.headers.get("location");
  if (r.status !== 302 || !to || new URL(to).protocol !== "https:" || !/(^|\.)github\.com$/.test(new URL(to).hostname)) throw new ReaderError("fetch_refused");
  const a = await fetch(to, { redirect: "error", signal: AbortSignal.timeout(900_000) });
  if (!a.ok || !a.body) throw new ReaderError("fetch_refused");
  const gz = createGunzip(), src = Readable.fromWeb(a.body); src.on("error", (e) => gz.destroy(e)); src.pipe(gz);
  try { return await readTar(gz, { strip: true }); } finally { src.destroy(); gz.destroy(); }
}
/** Local runs only. */
export async function fromLocal(repo, commit) {
  const p = spawn("git", ["-C", repo, "archive", "--format=tar", commit], { stdio: ["ignore", "pipe", "ignore"] });
  try { return await readTar(p.stdout); } finally { p.kill(); }
}
