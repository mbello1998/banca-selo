// Utilitarios compartilhados pelos scripts da banca-selo · auditoria.
// Zero dependencias externas: Node 18+ apenas.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIN = process.platform === 'win32';

export function args(argv = process.argv.slice(2)) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[++i] : true;
      o[k] = k in o ? [].concat(o[k], v) : v;
    } else o._.push(a);
  }
  return o;
}

export const list = (v, def) => (v && v !== true ? [].concat(v).join(',').split(',').map((s) => s.trim()).filter(Boolean) : def);
export const mkdir = (d) => fs.mkdirSync(d, { recursive: true });
export const exists = (f) => fs.existsSync(path.resolve(f));
export const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
export const readText = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
export const tail = (s, n = 25) => String(s || '').replace(/\x1b\[[0-9;]*m/g, '').trim().split(/\r?\n/).slice(-n).join('\n');

const CMD_SHIM = /^(npm|npx|pnpm|yarn|bun|pyright|golangci-lint|mvn|gradle|dotnet)$/i;
const ENV = { ...process.env, CI: '1', FORCE_COLOR: '0', NO_COLOR: '1', PYTHONDONTWRITEBYTECODE: '1' };
const notFound = (code, out) => code === 127 || code === 9009 || /is not recognized as an internal or external command|command not found|Python was not found/i.test(out);

function killTree(child) {
  if (!child.pid) return;
  if (WIN) spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' });
  else { try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} } }
}

export function runAsync(cmd, cmdArgs, { timeout = 300000, cwd = process.cwd(), maxOut = 2 * 1024 * 1024 } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let out = '', timedOut = false, done = false, child;
    try { child = spawn(cmd, cmdArgs, { cwd, env: ENV, shell: WIN && CMD_SHIM.test(cmd), detached: !WIN, windowsHide: true }); }
    catch (e) { return resolve({ code: null, naoAchou: true, out: String(e.message), ms: 0 }); }
    const add = (d) => { out += d; if (out.length > maxOut) out = out.slice(-maxOut); };
    child.stdout.on('data', add); child.stderr.on('data', add);
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeout);
    const finish = (code, err) => {
      if (done) return; done = true; clearTimeout(timer);
      resolve({ code, timeout: timedOut, naoAchou: (err && err.code === 'ENOENT') || notFound(code, out), out, ms: Date.now() - t0 });
    };
    child.on('error', (e) => finish(null, e));
    child.on('close', (code) => finish(code));
  });
}

export function run(cmd, cmdArgs, { timeout = 20000, cwd = process.cwd() } = {}) {
  const r = spawnSync(cmd, cmdArgs, { cwd, encoding: 'utf8', timeout, shell: WIN && CMD_SHIM.test(cmd), env: ENV, windowsHide: true });
  const out = (r.stdout || '') + (r.stderr || '');
  return { code: r.status, out, naoAchou: (r.error && r.error.code === 'ENOENT') || notFound(r.status, out) };
}

const PATHEXT = WIN ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';') : [''];
const hasCache = new Map();
export function has(cmd) {
  if (hasCache.has(cmd)) return hasCache.get(cmd);
  let ok = false;
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    if (WIN && /WindowsApps/i.test(dir) && /^python3?$/i.test(cmd)) continue;
    if (PATHEXT.some((e) => fs.existsSync(path.join(dir, cmd + e)))) { ok = true; break; }
  }
  hasCache.set(cmd, ok);
  return ok;
}

const G = ['-c', 'core.quotePath=false'];
export const git = (a, cwd = process.cwd()) => spawnSync('git', [...G, ...a], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

export function gitInfo(base = 'HEAD') {
  if (git(['rev-parse', '--is-inside-work-tree']).status !== 0) return null;
  const root = git(['rev-parse', '--show-toplevel']).stdout.trim();
  const temCommit = git(['rev-parse', '--verify', '-q', 'HEAD']).status === 0;
  if (!temCommit) return { root, semCommit: true };
  if (git(['rev-parse', '--verify', '-q', base + '^{commit}']).status !== 0) return { root, erro: `--diff "${base}" nao existe neste repo` };
  let ref = base;
  if (base !== 'HEAD') { const mb = git(['merge-base', base, 'HEAD']); if (mb.status === 0) ref = mb.stdout.trim(); }
  return { root, ref };
}

const rel = (root, f) => path.relative(process.cwd(), path.join(root, f));
const dentro = (f) => !f.startsWith('..') && fs.existsSync(f);

export function diffChanges(info) {
  const { root } = info;
  const untracked = git(['ls-files', '--others', '--exclude-standard']).stdout.split(/\r?\n/).filter(Boolean).map((f) => rel(root, f));
  if (info.semCommit) {
    const todos = [...new Set([...git(['ls-files']).stdout.split(/\r?\n/).filter(Boolean).map((f) => rel(root, f)), ...untracked])];
    return { arquivos: todos.filter(dentro), linhas: new Map(), novos: new Set(todos) };
  }
  const nomes = git(['diff', '--name-only', '--diff-filter=ACMR', info.ref]).stdout.split(/\r?\n/).filter(Boolean).map((f) => rel(root, f));
  const d = git(['diff', '-U0', '-w', '--no-color', '--no-ext-diff', info.ref]).stdout;
  const linhas = new Map();
  let cur = null;
  for (const l of d.split(/\r?\n/)) {
    const f = l.match(/^\+\+\+ b\/(.+)$/);
    if (f) { cur = rel(root, f[1]); linhas.set(cur, new Set()); continue; }
    if (l.startsWith('+++ ')) { cur = null; continue; }
    const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (h && cur) { const s = Number(h[1]), n = h[2] === undefined ? 1 : Number(h[2]); for (let i = 0; i < n; i++) linhas.get(cur).add(s + i); }
  }
  for (const f of nomes) if (!linhas.has(f)) linhas.set(f, new Set());
  return { arquivos: [...new Set([...nomes, ...untracked])].filter(dentro), linhas, novos: new Set(untracked) };
}

export function ignored(files) {
  if (!files.length) return new Set();
  const r = spawnSync('git', [...G, 'check-ignore', '--stdin'], { input: files.join('\n'), encoding: 'utf8' });
  return new Set((r.stdout || '').split(/\r?\n/).filter(Boolean).map((f) => path.normalize(f)));
}

export const SKIP_DIR = /^(node_modules|dist|build|out|\.git|\.next|\.nuxt|\.astro|\.svelte-kit|\.venv|venv|env|__pycache__|target|vendor|coverage|\.mypy_cache|\.pytest_cache|\.ruff_cache|\.turbo|\.cache|\.tox|site-packages|\.gradle|bin|obj|\.dart_tool|\.idea|Pods)$/;
export function walk(roots = ['.'], { maxFiles = 25000 } = {}) {
  const files = [];
  const go = (d, top) => {
    if (files.length >= maxFiles) return;
    if (!fs.existsSync(d)) { console.error(`--src: nao achei ${d}`); return; }
    if (fs.statSync(d).isFile()) return files.push(path.relative(process.cwd(), d));
    if (!top && fs.existsSync(path.join(d, '.git'))) return;
    for (const n of fs.readdirSync(d, { withFileTypes: true })) {
      if (n.isDirectory()) { if (!SKIP_DIR.test(n.name)) go(path.join(d, n.name), false); continue; }
      if (n.isFile()) files.push(path.relative(process.cwd(), path.join(d, n.name)));
    }
  };
  roots.forEach((r) => go(path.resolve(r), true));
  return files;
}

export const SECRETS = [
  ['chave-aws', /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['token-github', /\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/],
  ['chave-openai/anthropic', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}\b/],
  ['chave-stripe', /\b[rs]k_live_[A-Za-z0-9]{20,}\b/],
  ['token-slack', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ['chave-google', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['segredo-oauth-google', /\bGOCSPX-[A-Za-z0-9_-]{20,}\b/],
  ['token-npm', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['chave-sendgrid', /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/],
  ['chave-privada', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP |ENCRYPTED )?PRIVATE KEY-----/],
  ['senha-em-url', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"]+:[^\s@'"$<{]{3,}@[^\s'"]+/i],
  ['segredo-literal', /\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|senha)\b["']?\s*[:=]\s*["'][^"'\s$<{]{8,}["']/i],
];
export const PLACEHOLDER = /(?:x{4,}|\*{3,}|changeme|change_me|example|exemplo|placeholder|your[_-]|seu[_-]|<[^>]+>|dummy|fake|redacted|\.\.\.)/i;

export function fingerprint(roots = ['.']) {
  const h = crypto.createHash('sha1');
  const head = git(['rev-parse', 'HEAD']);
  if (head.status === 0) {
    h.update(head.stdout.trim());
    const st = git(['status', '--porcelain=v1', '-z', '--untracked-files=all']);
    const ents = (st.stdout || '').split('\0').filter((e) => e && !/^...(out\/|(.*\/)?(__pycache__|\.pytest_cache|\.mypy_cache|\.ruff_cache)\/)/.test(e)).sort();
    const root = git(['rev-parse', '--show-toplevel']).stdout.trim();
    for (const e of ents) {
      const f = path.join(root, e.slice(3));
      h.update(e);
      try { const s = fs.statSync(f); h.update(`${s.size}:${s.mtimeMs}`); } catch { h.update('x'); }
    }
  } else {
    for (const f of walk(roots).sort()) { try { const s = fs.statSync(f); h.update(`${f}:${s.size}:${s.mtimeMs}`); } catch {} }
  }
  return h.digest('hex').slice(0, 16);
}
