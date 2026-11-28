// banca:copia-sincronizada — argumentos, arquivos simples e execucao de comandos com timeout.
// Origem: banca-selo-auditoria/scripts/comum/processo.mjs. Edite la e rode `node tools/sync-comum.mjs`
// (tests/comum.test.mjs confere que a copia da banca-selo-backend esta igual).
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const WIN = process.platform === 'win32';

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

export const list = (v, def) =>
  v && v !== true
    ? []
        .concat(v)
        .join(',')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : def;
export const mkdir = (d) => fs.mkdirSync(d, { recursive: true });
export const exists = (f) => fs.existsSync(path.resolve(f));
// arquivo ausente ou invalido -> null/'' (quem chama decide se isso e erro)
export const readJson = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};
export const readText = (f) => {
  try {
    return fs.readFileSync(f, 'utf8');
  } catch {
    return '';
  }
};

// Ultimas n linhas da saida, sem codigos de cor.
export const tail = (s, n = 25) =>
  String(s || '')
    .replace(/\x1b\[[0-9;]*m/g, '')
    .trim()
    .split(/\r?\n/)
    .slice(-n)
    .join('\n');

// shell SO no Windows e SO para os .cmd/.bat (npm, mvn, gradle, bundle...). A linha de comando e
// montada aqui com aspas (o Node 24 depreca shell + lista de argumentos: DEP0190, sem escape).
const CMD_SHIM = /^(npm|npx|pnpm|yarn|bun|pyright|golangci-lint|mvn|mvnw\.cmd|gradle|gradlew\.bat|bundle|composer)$/i;
const aspasCmd = (a) =>
  /^[\w./:=@,+-]+$/.test(a)
    ? a
    : `"${String(a)
        .replace(/(\\*)"/g, '$1$1\\"')
        .replace(/(\\+)$/, '$1$1')}"`;
const comando = (cmd, cmdArgs) =>
  WIN && CMD_SHIM.test(cmd) ? { file: [cmd, ...cmdArgs].map(aspasCmd).join(' '), argv: [], shell: true } : { file: cmd, argv: cmdArgs, shell: false };
// NODE_TEST_CONTEXT: se a skill roda dentro de um `node --test`, o `node --test` do projeto herdava a
// variavel, virava "filho" do runner e saia 0 sempre (teste quebrado parecia passar).
const ENV = { ...process.env, CI: '1', FORCE_COLOR: '0', NO_COLOR: '1', PYTHONDONTWRITEBYTECODE: '1' };
delete ENV.NODE_TEST_CONTEXT;
const notFound = (code, out) =>
  code === 127 || code === 9009 || /is not recognized as an internal or external command|command not found|Python was not found/i.test(out);

// Mata a arvore inteira (no Windows, matar o shell deixa o npm/pytest filho rodando).
function killTree(child) {
  if (!child.pid) return;
  if (WIN) spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore', timeout: 10000 });
  else {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      // grupo inteiro (detached)
      try {
        child.kill('SIGKILL');
      } catch {
        /* banca:ok processo ja saiu */
      }
    }
  }
}

// Assincrono: permite rodar testes, tipos, lint e audit em paralelo.
export function runAsync(cmd, cmdArgs, { timeout = 300000, cwd = process.cwd(), maxOut = 2 * 1024 * 1024 } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let out = '',
      timedOut = false,
      done = false,
      child;
    const c = comando(cmd, cmdArgs);
    try {
      child = spawn(c.file, c.argv, { cwd, env: ENV, shell: c.shell, detached: !WIN, windowsHide: true });
    } catch (e) {
      return resolve({ code: null, naoAchou: true, out: String(e.message), ms: 0 });
    }
    const add = (d) => {
      out += d;
      if (out.length > maxOut) out = out.slice(-maxOut);
    }; // guarda so o fim
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, timeout);
    const finish = (code, err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, timeout: timedOut, naoAchou: (err && err.code === 'ENOENT') || notFound(code, out), out, ms: Date.now() - t0 });
    };
    child.on('error', (e) => finish(null, e));
    child.on('close', (code) => finish(code));
  });
}

// Sincrono, para sondas rapidas.
export function run(cmd, cmdArgs, { timeout = 20000, cwd = process.cwd() } = {}) {
  const c = comando(cmd, cmdArgs);
  const r = spawnSync(c.file, c.argv, { cwd, encoding: 'utf8', timeout, shell: c.shell, env: ENV, windowsHide: true });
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
    if (PATHEXT.some((e) => fs.existsSync(path.join(dir, cmd + e)))) {
      ok = true;
      break;
    }
  }
  hasCache.set(cmd, ok);
  return ok;
}

export const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
