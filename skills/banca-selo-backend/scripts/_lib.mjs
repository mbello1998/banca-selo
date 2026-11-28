// Utilitarios compartilhados pelos scripts da banca-selo · backend.
// Sem dependencias: so Node 18+ (fetch, child_process).
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIN = process.platform === 'win32';

// --flag valor ; flag repetida vira lista (ex.: --header A --header B)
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

// Ultimas n linhas da saida, sem codigos de cor.
export const tail = (s, n = 25) => String(s || '').replace(/\x1b\[[0-9;]*m/g, '').trim().split(/\r?\n/).slice(-n).join('\n');

// shell:true no Windows SO para os .cmd (npm/npx/pnpm/yarn/bun...): com shell,
// argumentos com espaco perdem as aspas (python -c "import x" vira python -c import x).
const CMD_SHIM = /^(npm|npx|pnpm|yarn|bun|pyright|golangci-lint)$/i;
const ENV = { ...process.env, CI: '1', FORCE_COLOR: '0', NO_COLOR: '1', PYTHONDONTWRITEBYTECODE: '1' };

// Mata a arvore inteira (no Windows, matar o shell deixa o npm/pytest filho rodando).
function killTree(child) {
  if (!child.pid) return;
  if (WIN) spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' });
  else { try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} } }
}

const notFound = (code, out) => code === 127 || code === 9009 || /is not recognized as an internal or external command|command not found|Python was not found/i.test(out);

// Assincrono: permite rodar testes, tipos, lint e audit em paralelo.
export function runAsync(cmd, cmdArgs, { timeout = 300000, cwd = process.cwd(), maxOut = 2 * 1024 * 1024 } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let out = '', timedOut = false, done = false;
    let child;
    try { child = spawn(cmd, cmdArgs, { cwd, env: ENV, shell: WIN && CMD_SHIM.test(cmd), detached: !WIN, windowsHide: true }); }
    catch (e) { return resolve({ code: null, naoAchou: true, out: String(e.message), ms: 0 }); }
    const add = (d) => { out += d; if (out.length > maxOut) out = out.slice(-maxOut); }; // guarda so o fim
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

// Sincrono, para sondas rapidas.
export function run(cmd, cmdArgs, { timeout = 20000, cwd = process.cwd() } = {}) {
  const r = spawnSync(cmd, cmdArgs, { cwd, encoding: 'utf8', timeout, shell: WIN && CMD_SHIM.test(cmd), env: ENV, windowsHide: true });
  const out = (r.stdout || '') + (r.stderr || '');
  return { code: r.status, out, naoAchou: (r.error && r.error.code === 'ENOENT') || notFound(r.status, out) };
}

// Procura executaveis no PATH sem abrir processo (where/which custam ~100 ms cada no Windows).
const PATHEXT = WIN ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';') : [''];
const hasCache = new Map();
export function has(cmd) {
  if (hasCache.has(cmd)) return hasCache.get(cmd);
  let ok = false;
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    // stub da Microsoft Store: "python" existe mas so abre a loja
    if (WIN && /WindowsApps/i.test(dir) && /^python3?$/i.test(cmd)) continue;
    if (PATHEXT.some((e) => fs.existsSync(path.join(dir, cmd + e)))) { ok = true; break; }
  }
  hasCache.set(cmd, ok);
  return ok;
}

// ---------- git ----------
const G = ['-c', 'core.quotePath=false']; // nomes com acento vinham entre aspas com \303 e sumiam
const git = (a) => spawnSync('git', [...G, ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

export function gitInfo(base = 'HEAD') {
  if (git(['rev-parse', '--is-inside-work-tree']).status !== 0) return null;
  const root = git(['rev-parse', '--show-toplevel']).stdout.trim();
  const temCommit = git(['rev-parse', '--verify', '-q', 'HEAD']).status === 0;
  if (!temCommit) return { root, semCommit: true };
  if (git(['rev-parse', '--verify', '-q', base + '^{commit}']).status !== 0) return { root, erro: `--base "${base}" nao existe neste repo` };
  // base que nao e HEAD (ex.: main): compara com o merge-base, como "git diff main...HEAD",
  // para nao contar o que entrou na main depois que o ramo saiu dela.
  let ref = base;
  if (base !== 'HEAD') { const mb = git(['merge-base', base, 'HEAD']); if (mb.status === 0) ref = mb.stdout.trim(); }
  return { root, ref };
}

const rel = (root, f) => path.relative(process.cwd(), path.join(root, f));

// Arquivos alterados (contra ref) + nao rastreados, e as linhas adicionadas de cada um.
// linhas: Map<arquivo, Set<linha>>; arquivo em `novos` = todas as linhas contam.
export function changes(info) {
  const { root } = info;
  const untracked = git(['ls-files', '--others', '--exclude-standard']).stdout.split(/\r?\n/).filter(Boolean).map((f) => rel(root, f));
  if (info.semCommit) {
    const todos = [...new Set([...git(['ls-files']).stdout.split(/\r?\n/).filter(Boolean).map((f) => rel(root, f)), ...untracked])];
    return { arquivos: todos.filter(dentro), linhas: new Map(), novos: new Set(todos) };
  }
  const nomes = git(['diff', '--name-only', '--diff-filter=ACMR', info.ref]).stdout.split(/\r?\n/).filter(Boolean).map((f) => rel(root, f));
  // -w: linha que so mudou de indentacao (ex.: entrou num bloco with/try) nao conta como nova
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
  // rastreado, alterado so em espaco em branco -> nao aparece no diff -w -> conjunto vazio
  for (const f of nomes) if (!linhas.has(f)) linhas.set(f, new Set());
  return { arquivos: [...new Set([...nomes, ...untracked])].filter(dentro), linhas, novos: new Set(untracked) };
}
const dentro = (f) => !f.startsWith('..') && fs.existsSync(f);

// Arquivos ignorados pelo git, numa chamada so.
export function ignored(files) {
  if (!files.length) return new Set();
  const r = spawnSync('git', [...G, 'check-ignore', '--stdin'], { input: files.join('\n'), encoding: 'utf8' });
  return new Set((r.stdout || '').split(/\r?\n/).filter(Boolean).map((f) => path.normalize(f)));
}

// ---------- varredura de pastas (sem git ou --full) ----------
const SKIP_DIR = /^(node_modules|dist|build|out|\.git|\.next|\.nuxt|\.venv|venv|env|__pycache__|target|vendor|coverage|\.mypy_cache|\.pytest_cache|\.ruff_cache|\.turbo|\.cache|\.tox|site-packages|\.gradle|bin|obj)$/;
export function walk(roots, { maxFiles = 20000 } = {}) {
  const files = [];
  const go = (d, top) => {
    if (files.length >= maxFiles) return;
    if (!fs.existsSync(d)) { console.error(`--src: nao achei ${d}`); return; }
    if (fs.statSync(d).isFile()) return files.push(path.relative(process.cwd(), d));
    // outro repo/worktree dentro deste (tem .git): nao e codigo deste projeto
    if (!top && fs.existsSync(path.join(d, '.git'))) return;
    for (const n of fs.readdirSync(d, { withFileTypes: true })) {
      if (n.isDirectory()) { if (!SKIP_DIR.test(n.name)) go(path.join(d, n.name), false); continue; }
      if (n.isFile()) files.push(path.relative(process.cwd(), path.join(d, n.name)));
    }
  };
  roots.forEach((r) => go(path.resolve(r), true));
  return files;
}

// URL local? (localhost, 127.x, ::1, 0.0.0.0)
export const isLocal = (u) => { try { const h = new URL(u).hostname; return /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|::1|0\.0\.0\.0)$/i.test(h); } catch { return false; } };

// ---------- rotas (probe e bench) ----------
// Git Bash (MSYS) troca "/rota" por "C:/Program Files/Git/rota" antes de chegar ao Node
const unmsys = (p) => p.replace(/^[a-z]:[\\/](?:program files(?: \(x86\))?[\\/])?git[\\/]?/i, '/').replace(/\\/g, '/');

// --url + --routes "GET /a,POST /b" ou --routes-file; aplica as travas de seguranca.
// Sai com codigo 2 (e mensagem) se algo for recusado.
export function routesFrom(o, n) {
  if (!o.url || o.url === true) { console.error('Informe --url http://localhost:PORTA'); process.exit(2); }
  const base = String(o.url).replace(/\/$/, '');
  if (!isLocal(base) && !o['allow-remote']) { console.error(`Recusado: ${base} nao e localhost. Use --allow-remote se for mesmo isso (ex.: staging). Nunca producao.`); process.exit(2); }
  let rotas;
  if (o['routes-file']) rotas = readJson(String(o['routes-file']));
  else rotas = list(o.routes, ['GET /']).map((s) => { const m = unmsys(s).match(/^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\s+(.+)$/i); return m ? { method: m[1].toUpperCase(), path: m[2] } : { method: 'GET', path: unmsys(s) }; });
  if (!Array.isArray(rotas) || !rotas.length) { console.error('--routes-file invalido ou sem rotas'); process.exit(2); }
  rotas = rotas.map((r) => ({ ...r, method: (r.method || 'GET').toUpperCase(), path: r.path.startsWith('/') ? r.path : '/' + r.path }));
  const mut = rotas.filter((r) => !/^(GET|HEAD|OPTIONS)$/.test(r.method));
  if (mut.length && !o['allow-write']) { console.error(`Recusado: ${mut.map((r) => r.method + ' ' + r.path).join(', ')} altera dados e roda ${n}+ vezes. Use --allow-write (so contra banco de teste).`); process.exit(2); }
  // --header repetivel; cada um "Nome: valor" (valor pode ter ; como em Cookie)
  const headers = {};
  for (const h of [].concat(o.header || []).filter((x) => x !== true)) { const i = String(h).indexOf(':'); if (i > 0) headers[String(h).slice(0, i).trim()] = String(h).slice(i + 1).trim(); }
  return { base, rotas, headers };
}

export const pct = (arr, q) => { if (!arr.length) return null; const a = [...arr].sort((x, y) => x - y); return Math.round(a[Math.min(a.length - 1, Math.max(0, Math.ceil(q * a.length) - 1))] * 10) / 10; };

// Requisicao HTTP com node:http (o fetch do Node recusa as "bad ports" do padrao Fetch:
// 5060, 5061, 6000, 6665-6669, 10080...). Devolve o corpo inteiro, ja descomprimido se veio gzip/br.
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
export function httpReq(base, r, { headers = {}, timeout = 10000, agent } = {}) {
  const U = new URL(base);
  const lib = U.protocol === 'https:' ? https : http;
  return new Promise((resolve) => {
    const t0 = performance.now();
    const body = r.body === undefined ? null : typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
    const h = { ...headers, ...(r.headers || {}) };
    if (body) { h['content-type'] ||= 'application/json'; h['content-length'] = Buffer.byteLength(body); }
    const q = lib.request({ hostname: U.hostname, port: U.port || (U.protocol === 'https:' ? 443 : 80), path: (U.pathname.replace(/\/$/, '') || '') + r.path, method: r.method || 'GET', headers: h, agent, timeout }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d));
      res.on('end', () => {
        let buf = Buffer.concat(parts);
        const enc = res.headers['content-encoding'];
        try { if (enc === 'gzip') buf = zlib.gunzipSync(buf); else if (enc === 'br') buf = zlib.brotliDecompressSync(buf); else if (enc === 'deflate') buf = zlib.inflateSync(buf); } catch {}
        resolve({ ms: performance.now() - t0, status: res.statusCode, headers: res.headers, text: buf.toString('utf8'), reusou: q.reusedSocket, http: res.httpVersion, bytesRede: parts.reduce((s, p) => s + p.length, 0) });
      });
      res.on('error', (e) => resolve({ ms: performance.now() - t0, erro: e.code || e.message }));
    });
    q.on('timeout', () => q.destroy(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })));
    q.on('error', (e) => resolve({ ms: performance.now() - t0, erro: e.code === 'TIMEOUT' ? `timeout ${timeout} ms` : e.code || e.message }));
    if (body) q.write(body);
    q.end();
  });
}

// ---------- segredos (check: codigo; bench: log do servidor) ----------
// So padroes de alta precisao. O valor NUNCA vai para a saida.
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

// ---------- impressao digital do codigo (cache das etapas do check) ----------
// Muda quando qualquer arquivo rastreado/alterado/novo muda. Barato: so HEAD + stat dos alterados.
import crypto from 'node:crypto';
export function fingerprint(roots = ['.']) {
  const h = crypto.createHash('sha1');
  const head = spawnSync('git', [...G, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  if (head.status === 0) {
    h.update(head.stdout.trim());
    const st = spawnSync('git', [...G, 'status', '--porcelain=v1', '-z', '--untracked-files=all'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    // out/ e caches de ferramenta mudam a cada execucao: fora da impressao digital
    const ents = (st.stdout || '').split('\0').filter((e) => e && !/^...(out\/|(.*\/)?(__pycache__|\.pytest_cache|\.mypy_cache|\.ruff_cache)\/)/.test(e)).sort();
    const root = spawnSync('git', [...G, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).stdout.trim();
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
