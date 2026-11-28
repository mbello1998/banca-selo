#!/usr/bin/env node
// Auditoria universal da banca-selo (qualquer linguagem, projeto inteiro ou --diff).
//
//   node audit.mjs                           # projeto inteiro
//   node audit.mjs --diff main               # apenas o diff contra main (merge-base)
//   node audit.mjs --src packages            # pasta(s) especifica(s)
//   node audit.mjs --arch out/audit-arch.json --deps out/audit-deps.json
//
// Zero dependencias: Node 18+ apenas. Roda ferramentas que o projeto ja tem (nunca instala nada).

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { args, list, mkdir, exists, readJson, readText, tail, run, runAsync, has, gitInfo, diffChanges, ignored, walk, SECRETS, PLACEHOLDER, fingerprint } from './_lib.mjs';

const t0 = Date.now();
const o = args();
const skip = new Set(list(o.skip, []));
const roots = list(o.src, ['.']);
const timeout = (Number(o.timeout) || 300) * 1000;
const jobs = Math.max(1, Number(o.jobs) || 3);
const outFile = path.resolve(o.out && o.out !== true ? o.out : 'out/audit.json');
const cacheDir = path.join(path.dirname(outFile), '.cache');

// ---------- escopo e linguagens ----------
let modo, arquivos, linhas = new Map(), novos = new Set(), gitOk = false;
const info = o.diff ? gitInfo(o.diff === true ? 'HEAD' : String(o.diff)) : null;
if (info && info.erro) { console.error(`\n${info.erro}. Use --diff HEAD/main ou sem --diff.\n`); process.exit(2); }
if (o.diff && !info) { console.error('\n--diff exige repositorio git.\n'); process.exit(2); }
if (info) {
  gitOk = true;
  const ch = diffChanges(info);
  arquivos = ch.arquivos; linhas = ch.linhas; novos = ch.novos;
  modo = info.semCommit ? 'repo sem commit (tudo e novo)' : (o.diff === true || o.diff === 'HEAD') ? 'diff contra HEAD' : `diff contra merge-base com ${o.diff}`;
} else {
  const g = gitInfo('HEAD');
  gitOk = !!g;
  arquivos = walk(roots);
  modo = o.src ? `escopo (${roots.join(', ')})` : 'projeto inteiro';
}

const CODE_EXT = /\.(m?[jt]sx?|cjs|cts|mts|py|go|rs|java|kt|kts|cs|php|rb|swift|c|cc|cpp|h|hpp|astro|vue|svelte|html|css|scss|sql|sh|ps1|tf|hcl|dart|ya?ml|toml|ini|cfg|conf|properties)$/i;
const SENS_NAME = /(^|[\\/])(\.env(\.[\w.-]+)?|client_secret[^\\/]*\.json|credentials?\.json|service[-_]?account[^\\/]*\.json|token\.json|[^\\/]*\.pem|[^\\/]*\.p12|[^\\/]*\.pfx|id_(rsa|ed25519|ecdsa)|\.npmrc|\.pypirc|cookies\.txt|\.netrc|settings\.local\.json)$/i;
const ENV_OK = /\.env\.(example|sample|template|dist)$/i;
const LOCK_IGNORE = /(^|[\\/])(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|poetry\.lock|uv\.lock|Cargo\.lock|go\.sum)$/;
const TEST_FILE = /(^|[\\/])(tests?|__tests__|spec|fixtures?|testdata)[\\/]|\.(test|spec)\.[a-z]+$|(^|[\\/])test_[^\\/]+\.py$|_test\.(py|go)$|conftest\.py$/i;
const DOCKER_FILE = /(^|[\\/])(Dockerfile(\.[^\\/]+)?|docker-compose\.ya?ml|compose\.ya?ml)$/i;
const GHA_FILE = /[\\/]?\.github[\\/]workflows[\\/][^\\/]+\.ya?ml$/i;
const AGENT_DOC = /(^|[\\/])(README|CLAUDE|AGENTS|GEMINI)\.md$/i;
const AGENT_CFG = /(^|[\\/])(\.claude|\.gemini|\.codex)[\\/]|mcp[^\\/]*\.json$/i;

const porExt = {};
for (const f of arquivos) {
  if (!CODE_EXT.test(f) && !DOCKER_FILE.test(f)) continue;
  const ext = path.extname(f).toLowerCase() || path.basename(f);
  porExt[ext] = (porExt[ext] || 0) + 1;
}
const codeFiles = arquivos.filter((f) => (CODE_EXT.test(f) || DOCKER_FILE.test(f)) && !LOCK_IGNORE.test(f));
const escala = codeFiles.length < 20 ? 'SMALL' : codeFiles.length <= 200 ? 'MEDIUM' : 'LARGE';

// ---------- deteccao de stacks e verificadores nativos ----------
const pkg = readJson('package.json');
const stacks = [];
if (pkg) stacks.push('node');
if (exists('pyproject.toml') || exists('requirements.txt') || exists('setup.py') || exists('Pipfile') || exists('setup.cfg')) stacks.push('python');
if (exists('go.mod')) stacks.push('go');
if (exists('Cargo.toml')) stacks.push('rust');
if (exists('pom.xml') || exists('build.gradle') || exists('build.gradle.kts')) stacks.push('jvm');
if (arquivos.some((f) => /\.csproj$|\.sln$/i.test(f))) stacks.push('dotnet');
if (exists('composer.json')) stacks.push('php');
if (exists('Gemfile')) stacks.push('ruby');
if (arquivos.some((f) => DOCKER_FILE.test(f))) stacks.push('docker');
if (arquivos.some((f) => GHA_FILE.test(f))) stacks.push('github-actions');
if (arquivos.some((f) => /\.tf$/i.test(f))) stacks.push('terraform');

const pm = exists('pnpm-lock.yaml') ? 'pnpm' : exists('yarn.lock') ? 'yarn' : exists('bun.lockb') || exists('bun.lock') ? 'bun' : 'npm';
const npmScript = (names) => {
  const s = (pkg && pkg.scripts) || {};
  const n = names.find((k) => s[k] && !/no test specified/.test(s[k]));
  return n ? { cmd: pm, args: ['run', n], label: `${pm} run ${n}` } : null;
};

let py = null, pyMods = {};
if (stacks.includes('python')) {
  for (const c of ['python', 'python3', 'py']) {
    if (!has(c)) continue;
    const r = run(c, ['-c', 'import importlib.util as u,json;print(json.dumps({m:bool(u.find_spec(m)) for m in ["pytest","mypy","ruff","flake8"]}))']);
    if (r.code === 0) { try { pyMods = JSON.parse(r.out.trim().split(/\r?\n/).pop()); py = c; break; } catch {} }
  }
}
const pyproject = readText('pyproject.toml'), setupCfg = readText('setup.cfg'), toxIni = readText('tox.ini');

function pytestCmd() {
  if (!py || !pyMods.pytest) return null;
  const base = ['-m', 'pytest', '-q', '--maxfail=5', '-p', 'no:cacheprovider', '--no-header'];
  const cfg = exists('pytest.ini') || /\[tool\.pytest/.test(pyproject) || /\[tool:pytest\]/.test(setupCfg) || /\[pytest\]/.test(toxIni);
  if (cfg) return { cmd: py, args: base, label: 'pytest (config do projeto)' };
  const dir = ['tests', 'test'].find((d) => exists(d) && fs.statSync(d).isDirectory());
  if (dir) {
    const soltos = fs.readdirSync('.').filter((f) => /^test_.*\.py$|_test\.py$/.test(f)).length;
    return { cmd: py, args: [...base, dir], label: `pytest ${dir}`, nota: soltos ? `${soltos} test_*.py na raiz fora (sem pytest.ini/testpaths)` : undefined };
  }
  if (fs.readdirSync('.').some((f) => /^test_.*\.py$|_test\.py$/.test(f))) return { cmd: py, args: base, label: 'pytest' };
  return null;
}

function cached(lockfiles, c) {
  if (!c || o['no-cache']) return c;
  const lock = lockfiles.find(exists);
  if (!lock) return c;
  const h = crypto.createHash('sha1').update(c.label + readText(lock)).digest('hex').slice(0, 16);
  const f = path.join(cacheDir, `audit-${h}.json`);
  const hit = readJson(f);
  if (hit && Date.now() - hit.t < 864e5) return { ...c, cache: hit };
  return { ...c, salvarCache: f };
}

const plano = [];
const etapa = (nome, stack, c) => plano.push({ etapa: nome, stack, c });

if (stacks.includes('node')) {
  etapa('testes', 'node', npmScript(['test', 'test:unit', 'tests']));
  const tsc = npmScript(['typecheck', 'type-check', 'check-types', 'tsc', 'types']) || (exists('node_modules/typescript') ? { cmd: 'npx', args: ['--no-install', 'tsc', '--noEmit'], label: 'npx tsc --noEmit' } : null);
  etapa('tipos', 'node', exists('tsconfig.json') ? tsc : null);
  etapa('lint', 'node', npmScript(['lint', 'lint:check', 'eslint']));
  const npmJson = (out) => { try { return JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)); } catch { return null; } };
  etapa('audit', 'node', pm === 'npm' && (exists('package-lock.json') || exists('npm-shrinkwrap.json')) ? cached(['package-lock.json', 'npm-shrinkwrap.json'], {
    cmd: 'npm', args: ['audit', '--json', '--audit-level=high'], label: 'npm audit',
    interpret: (r) => { const j = npmJson(r.out); if (!j || j.error) return 'nao-verificado'; const v = (j.metadata && j.metadata.vulnerabilities) || {}; return (v.high || 0) + (v.critical || 0) > 0 ? 'falhou' : 'passou'; },
    extra: (r) => { const j = npmJson(r.out); return j && j.metadata && j.metadata.vulnerabilities; },
  }) : null);
}
if (stacks.includes('python')) {
  etapa('testes', 'python', pytestCmd());
  const mypyCfg = /\[tool\.mypy\]/.test(pyproject) || exists('mypy.ini') || /\[mypy\]/.test(setupCfg);
  etapa('tipos', 'python', mypyCfg && py && pyMods.mypy ? { cmd: py, args: ['-m', 'mypy', '.'], label: 'mypy .' }
    : /\[tool\.pyright\]/.test(pyproject) || exists('pyrightconfig.json') ? (has('pyright') ? { cmd: 'pyright', args: [], label: 'pyright' } : null) : null);
  const ruffCfg = /\[tool\.ruff/.test(pyproject) || exists('ruff.toml') || exists('.ruff.toml');
  etapa('lint', 'python', ruffCfg && py && pyMods.ruff ? { cmd: py, args: ['-m', 'ruff', 'check', '.'], label: 'ruff check .' }
    : (exists('.flake8') || /\[flake8\]/.test(setupCfg + toxIni)) && py && pyMods.flake8 ? { cmd: py, args: ['-m', 'flake8'], label: 'flake8' } : null);
  etapa('audit', 'python', has('pip-audit') ? cached(['requirements.txt', 'poetry.lock', 'Pipfile.lock', 'uv.lock'], { cmd: 'pip-audit', args: exists('requirements.txt') ? ['-r', 'requirements.txt'] : [], label: 'pip-audit',
    interpret: (r, s) => (/ConnectionError|Max retries|Name or service not known|getaddrinfo|Failed to resolve/i.test(r.out) ? 'nao-verificado' : s) }) : null);
}
if (stacks.includes('go')) {
  const go = has('go');
  etapa('testes', 'go', go ? { cmd: 'go', args: ['test', './...'], label: 'go test ./...' } : null);
  etapa('tipos', 'go', go ? { cmd: 'go', args: ['vet', './...'], label: 'go vet ./...' } : null);
  etapa('lint', 'go', has('golangci-lint') ? { cmd: 'golangci-lint', args: ['run'], label: 'golangci-lint run' } : null);
  etapa('audit', 'go', has('govulncheck') ? cached(['go.sum'], { cmd: 'govulncheck', args: ['./...'], label: 'govulncheck ./...' }) : null);
}
if (stacks.includes('rust')) {
  const cargo = has('cargo');
  etapa('testes', 'rust', cargo ? { cmd: 'cargo', args: ['test', '--quiet'], label: 'cargo test' } : null);
  etapa('tipos', 'rust', cargo ? { cmd: 'cargo', args: ['check', '--quiet'], label: 'cargo check' } : null);
  etapa('lint', 'rust', cargo && has('cargo-clippy') ? { cmd: 'cargo', args: ['clippy', '--quiet', '--', '-D', 'warnings'], label: 'cargo clippy' } : null);
  etapa('audit', 'rust', has('cargo-audit') ? cached(['Cargo.lock'], { cmd: 'cargo', args: ['audit'], label: 'cargo audit' }) : null);
}
if (stacks.includes('dotnet') && has('dotnet')) {
  etapa('testes', 'dotnet', { cmd: 'dotnet', args: ['test', '--nologo', '--verbosity', 'quiet'], label: 'dotnet test' });
}

const paralelo = stacks.some((s) => s === 'rust' || s === 'go' || s === 'dotnet') ? 1 : jobs;
console.error(`\nBANCA-SELO AUDITORIA — escopo ${modo} (${codeFiles.length} arquivo(s), escala ${escala}), ${plano.filter((p) => p.c && !skip.has(p.etapa)).length} etapa(s)\n`);

async function rodar({ etapa: nome, stack, c: c0 }) {
  let c = c0;
  if (skip.has(nome)) return { etapa: nome, stack, comando: c ? c.label : null, status: 'pulado' };
  if (!c) return { etapa: nome, stack, comando: null, status: 'nao-configurado' };
  if (!c.cache && !o['no-cache'] && nome !== 'audit') {
    const fp = (rodar.fp ||= fingerprint(roots));
    const f = path.join(cacheDir, `etapa-${crypto.createHash('sha1').update(fp + stack + c.label).digest('hex').slice(0, 16)}.json`);
    const hit = readJson(f);
    if (hit && Date.now() - hit.t < 864e5) c = { ...c, cache: hit };
    else c = { ...c, salvarCache: f };
  }
  if (c.cache) { console.error(`  ${nome} (${stack}): ${c.label} ... ${c.cache.status} (cache)`); return { etapa: nome, stack, comando: c.label, status: c.cache.status, cache: true, extra: c.cache.extra, saida: c.cache.saida, nota: c.nota }; }
  const r = await runAsync(c.cmd, c.args, { timeout });
  let status = r.code === 0 ? 'passou' : 'falhou';
  if (r.naoAchou && !r.timeout) status = 'nao-configurado';
  if (c.interpret && !r.timeout) status = c.interpret(r, status);
  if (/pytest/.test(c.label) && r.code === 5) status = 'nao-configurado';
  const res = { etapa: nome, stack, comando: c.label, status, ms: r.ms, timeout: r.timeout || undefined, saida: status === 'passou' ? undefined : tail(r.out), extra: c.extra && c.extra(r), nota: c.nota };
  console.error(`  ${nome} (${stack}): ${c.label} ... ${status}${r.timeout ? ' (timeout)' : ''} (${(r.ms / 1000).toFixed(1)} s)`);
  if (c.salvarCache && !r.timeout && (status === 'passou' || status === 'falhou')) { mkdir(cacheDir); fs.writeFileSync(c.salvarCache, JSON.stringify({ t: Date.now(), status, extra: res.extra, saida: res.saida })); }
  return res;
}

const etapas = new Array(plano.length);
let prox = 0;
await Promise.all(Array.from({ length: Math.min(paralelo, plano.length) }, async () => { while (prox < plano.length) { const i = prox++; etapas[i] = await rodar(plano[i]); } }));

// ---------- varredura universal ----------
const DEBUG = [
  ['console.log', /^\s*console\.(log|debug|dir|trace)\(/, /\.(m?[jt]sx?|cjs|cts|mts)$/i],
  ['debugger', /^\s*debugger\s*;?\s*$/, /\.(m?[jt]sx?|cjs|cts|mts)$/i],
  ['print()', /^\s*print\(/, /\.py$/i],
  ['breakpoint/pdb', /^\s*(breakpoint\(\)|import i?pdb|i?pdb\.set_trace\(\))/, /\.py$/i],
  ['fmt.Println', /^\s*fmt\.Print(ln|f)?\(/, /\.go$/i],
  ['dbg!', /\bdbg!\(/, /\.rs$/i],
  ['var_dump/dd', /^\s*(var_dump|dd|dump)\(/, /\.php$/i],
];
const CLI = /\bargparse\b|\bimport click\b|\bimport typer\b|\bsys\.argv\b|\bcommander\b|\byargs\b|process\.argv|^#!/m;
const MAIN = /^if __name__ == ["']__main__["']\s*:/m;
const SERVIDOR = /serve_forever|HTTPServer|TCPServer|\.listen\(|app\.run\(|uvicorn|createServer|gunicorn|web\.run_app|FastAPI|Express|gin\.Default|actix_web/;
const ehCli = (f, txt) => /(^|[\\/])(bin|scripts?|cli|cmd|tools?)[\\/]/i.test(f) || CLI.test(txt.slice(0, 4000)) || (MAIN.test(txt) && !SERVIDOR.test(txt));
const CONFLICT = /^(<{7}|>{7})( |$)|^={7}$/;

const SUSPEITAS = [
  ['sql-montado-com-string', /\b(SELECT|INSERT|UPDATE|DELETE)\b[^;\n]*(\$\{|["'`]\s*\+\s*\w|\bf["']|%\s*\(|\.format\()/i],
  ['catch-vazio', /catch\s*(\([^)]*\))?\s*\{\s*\}|except(\s+[\w.,() ]+)?\s*:\s*pass\b|if err != nil \{\s*\}/],
  ['http-sem-timeout', /\brequests\.(get|post|put|patch|delete|head|request)\((?![^)]*timeout)|\bhttpx\.(get|post|put|patch|delete)\((?![^)]*timeout)|\burlopen\((?![^)]*timeout)|\bhttp\.Get\(|\bhttp\.DefaultClient\b/],
  ['subprocess-sem-timeout', /\bsubprocess\.(run|call|check_call|check_output)\((?![^)]*timeout)|\bexecSync\((?![^)]*timeout)|\bspawnSync\((?![^)]*timeout)/],
  ['sleep-bloqueante', /\btime\.sleep\(|\bAtomics\.wait\(|\bthread::sleep\(|\bTime\.sleep\b/],
  ['cors-aberto', /Access-Control-Allow-Origin['"]?\s*[,:]\s*['"]\*['"]|cors\(\s*\)|origins?\s*[:=]\s*\[?\s*['"]\*['"]/i],
  ['verificacao-tls-desligada', /verify\s*=\s*False|rejectUnauthorized\s*:\s*false|InsecureSkipVerify\s*:\s*true|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/],
  ['eval/exec', /(?<![\w.])(eval|exec)\(|new Function\(|child_process.*exec\(|shell\s*=\s*True/],
  ['desserializacao-insegura', /\bpickle\.loads?\(|\byaml\.load\((?![^)]*SafeLoader)|\bunserialize\(|\bObjectInputStream\b|\bmarshal\.loads\(/],
  ['xss-html-cru', /\.innerHTML\s*=(?!\s*["'`][^"'`$]*["'`]\s*;?\s*$)|dangerouslySetInnerHTML|\bv-html=|\|\s*safe\b|\bmark_safe\(|autoescape\s+off/],
  ['comando-montado', /\bos\.system\(|\bos\.popen\(|\bRuntime\.getRuntime\(\)\.exec\(|\bexec\.Command\("(sh|bash|cmd)"/],
  ['caminho-de-arquivo-do-usuario', /\b(open|readFile|readFileSync|createReadStream|send_file|sendFile)\([^)]*\b(req|request)\.(query|params|body|args|GET|POST|files)/],
  ['sharp-edge-cripto-fraca', /\b(hashlib\.(md5|sha1)|crypto\.createHash\(['"](?:md5|sha1)['"]\)|alg['"]?\s*[:=]\s*['"]none['"])/i],
  ['sharp-edge-timeout-zero', /\b(timeout|lifetime|ttl|max_attempts)\s*=\s*(?:0|-1)\b/],
  ['supressao-de-tipos', /\b(@ts-ignore|@ts-nocheck|#\s*type:\s*ignore|as\s+any\b)/],
];
const ENTRADA = /\b(req|request)\.(query|params|body|args|form|json|GET|POST|headers|cookies|files|data)\b|\binput\(|\bsys\.argv\b|\bprocess\.argv\b|\bctx\.(query|params|request)\b|\bc\.(Query|Param|PostForm)\(/;

const segredos = [], debug = [], conflitos = [], suspeitas = [], linksQuebrados = [], configRisco = [];
const MAX_BYTES = 1024 * 1024;

if (!skip.has('varredura')) {
  const sens = arquivos.filter((f) => SENS_NAME.test(f) && !ENV_OK.test(f));
  const ign = gitOk ? ignored(sens) : new Set();
  const gi = readText('.gitignore');
  for (const f of sens) {
    const ok = gitOk ? ign.has(path.normalize(f)) : new RegExp('^\\s*/?' + path.basename(f).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$', 'm').test(gi);
    if (!ok) segredos.push({ at: f, regra: /\.env/i.test(f) ? 'arquivo-.env-fora-do-gitignore' : 'arquivo-sensivel-fora-do-gitignore' });
  }

  for (const f of codeFiles) {
    if (SENS_NAME.test(f)) continue;
    let st; try { st = fs.statSync(f); } catch { continue; }
    if (st.size > MAX_BYTES) continue;
    const txt = readText(f);
    if (!txt || txt.includes('\u0000')) continue;
    const ehTeste = TEST_FILE.test(f), ehC = ehCli(f, txt);
    const limpa = (l) => (SECRETS.some(([, re]) => re.test(l)) ? '(linha omitida: parece ter segredo)' : l.trim().slice(0, 120));
    const ls = txt.split(/\r?\n/);
    const novas = o.diff && !novos.has(f) ? linhas.get(f) || new Set() : null;
    const idx = novas ? [...novas].filter((n) => n <= ls.length) : ls.map((_, i) => i + 1);

    for (const n of idx) {
      const l = ls[n - 1];
      if (!l || !l.trim()) continue;
      const at = `${f}:${n}`;
      if (CONFLICT.test(l)) conflitos.push({ at });
      for (const [regra, re] of SECRETS) {
        const m = l.match(re);
        if (m && !PLACEHOLDER.test(m[0]) && !/process\.env|os\.environ|getenv|env\(/.test(l)) { segredos.push({ at, regra }); break; }
      }
      const ok = /banca:ok|contrato:ok/.test(l);
      if (!ehTeste && !ok && !/\b(noqa|eslint-disable|nolint)\b/.test(l)) {
        for (const [regra, re, ext] of DEBUG) if (ext.test(f) && re.test(l)) {
          (ehC ? suspeitas : debug).push({ at, regra: ehC ? `saida-no-console (${regra}, CLI)` : regra, linha: limpa(l) }); break;
        }
      }
      if (!ok && !ehTeste) {
        for (const [regra, re] of SUSPEITAS) if (re.test(l) && !(regra === 'eval/exec' && /\.(ya?ml|toml|ini|cfg)$/i.test(f))) {
          suspeitas.push({ at, regra, linha: limpa(l), ...(ENTRADA.test(l) ? { entradaDoUsuario: true } : {}) });
        }
      }
    }

    if (ls.length > 1000 && !ehTeste) suspeitas.push({ at: f, regra: 'arquivo-gigante', linha: `${ls.length} linhas` });

    // Docker / Compose
    if (/Dockerfile/i.test(path.basename(f))) {
      if (!/^\s*USER\s+/m.test(txt)) suspeitas.push({ at: f, regra: 'docker-sem-user', linha: 'Dockerfile sem instrucao USER (pode rodar como root)' });
      if (/^\s*FROM\s+\S+:latest\b/mi.test(txt)) suspeitas.push({ at: f, regra: 'docker-tag-latest', linha: 'FROM usando :latest sem versao fixa' });
      if (/curl[^\n]*\|\s*(?:ba)?sh\b|wget[^\n]*\|\s*(?:ba)?sh\b/i.test(txt)) suspeitas.push({ at: f, regra: 'docker-pipe-to-shell', linha: 'curl/wget canalizado para shell no build' });
    }
    // GitHub Actions
    if (GHA_FILE.test(f)) {
      if (/pull_request_target\b/.test(txt) && /actions\/checkout/.test(txt)) suspeitas.push({ at: f, regra: 'gha-pull-request-target', linha: 'pull_request_target com checkout (risco de RCE em PRs de fork)', entradaDoUsuario: true });
      if (/\$\{\{\s*github\.event\.(?:issue|pull_request|comment|head_commit|discussion)/.test(txt)) suspeitas.push({ at: f, regra: 'gha-script-injection', linha: 'github.event.* interpolado em workflow', entradaDoUsuario: true });
      if (/uses:\s*[\w.-]+\/[\w.-]+@(?:main|master)\b/.test(txt)) suspeitas.push({ at: f, regra: 'gha-action-sem-pin', linha: 'Action referenciada por @main/@master em vez de tag/SHA' });
    }
  }

  // Config de agentes / MCP (inclui .json e arquivos de config dentro de .claude/.gemini/.codex)
  for (const f of arquivos.filter((x) => AGENT_CFG.test(x) && /\.(json|ya?ml|toml|sh|ps1)$/i.test(x))) {
    const txt = readText(f);
    if (/--dangerously-skip-permissions|allowedTools[^}]*["']\*["']|"autoApprove"\s*:\s*true/i.test(txt)) {
      configRisco.push({ at: f, regra: 'agente-permissao-aberta', linha: 'permissao irrestrita/skip-permissions em arquivo de configuracao' });
    }
  }

  // Links internos quebrados em Markdown de documentacao
  for (const f of arquivos.filter((x) => AGENT_DOC.test(x))) {
    const txt = readText(f), dir = path.dirname(path.resolve(f));
    for (const m of txt.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
      const link = m[1];
      if (/^(https?:|mailto:|data:|file:|<|\$|\{)/i.test(link) || link.includes('*')) continue;
      const alvo = path.resolve(dir, link.split('?')[0]);
      if (!fs.existsSync(alvo)) linksQuebrados.push({ at: f, link });
    }
  }

  suspeitas.sort((a, b) => (b.entradaDoUsuario ? 1 : 0) - (a.entradaDoUsuario ? 1 : 0));
}

// ---------- tetos de nota ----------
const caps = {};
const cap = (crit, motivo, teto = 6) => { const c = (caps[crit] ||= { teto, motivos: [] }); c.teto = Math.min(c.teto, teto); c.motivos.push(motivo); };
const naoVerificado = [];

for (const e of etapas) {
  const tag = `${e.etapa} (${e.stack})`;
  if (e.status === 'falhou') {
    if (e.etapa === 'testes') { cap('confiabilidade', `${tag}: ${e.timeout ? 'estourou o tempo' : 'falhou'}`); cap('cobertura-verificacao', `${tag}: testes quebrados`); }
    if (e.etapa === 'tipos') { cap('confiabilidade', `${tag}: erro de tipo`); cap('manutencao', `${tag}: erro de tipo`); }
    if (e.etapa === 'lint') cap('manutencao', `${tag}: lint falhou`);
    if (e.etapa === 'audit') { cap('seguranca', `${tag}: vulnerabilidade alta/critica`); cap('supply-chain', `${tag}: vulnerabilidade alta/critica`); }
  }
  if (e.status === 'nao-verificado') naoVerificado.push(`${tag}: nao deu para verificar (offline?)`);
  if (e.status === 'pulado') naoVerificado.push(`${tag}: pulado com --skip`);
  if (e.nota) naoVerificado.push(`${tag}: ${e.nota}`);
}

const codeExec = codeFiles.filter((f) => /\.(m?[jt]sx?|cjs|cts|mts|py|go|rs|java|kt|cs|php|rb|swift)$/i.test(f) && !TEST_FILE.test(f));
const temTestes = etapas.some((e) => e.etapa === 'testes' && (e.status === 'passou' || e.status === 'falhou'));
if (codeExec.length > 0 && !skip.has('testes') && !temTestes) {
  cap('cobertura-verificacao', 'nenhum teste configurado para codigo executavel');
  cap('confiabilidade', 'sem suite de testes verificavel');
}
if (segredos.length) { cap('seguranca', `${segredos.length} segredo(s)/arquivo(s) sensivel(is)`); cap('higiene-repo', `${segredos.length} item(ns) sensivel(is) fora do .gitignore`); }
if (conflitos.length) { cap('confiabilidade', `${conflitos.length} conflito(s) de merge`); cap('manutencao', 'conflito de merge nao resolvido'); }
if (debug.length) cap('manutencao', `${debug.length} sobra(s) de debug`);
if (debug.some((d) => /console\.log|print|fmt\.Print/.test(d.regra))) cap('observabilidade', 'sobra de debug no lugar de logger');
if (configRisco.length) cap('seguranca', `${configRisco.length} configuracao(oes) de agente com permissao irrestrita`);
if (linksQuebrados.length) cap('higiene-repo', `${linksQuebrados.length} link(s) interno(s) quebrado(s) na documentacao`);

// Integracao --arch e --deps
let arch = null, deps = null;
if (o.arch && o.arch !== true) {
  arch = readJson(String(o.arch));
  if (!arch) console.error(`--arch: nao consegui ler ${o.arch}`);
  else {
    if (arch.ciclos && arch.ciclos.length) cap('arquitetura', `${arch.ciclos.length} ciclo(s) de dependencia entre modulos`);
    if (arch.gigantes && arch.gigantes.length > 2) cap('arquitetura', `${arch.gigantes.length} arquivos > 1000 linhas (monolitos)`);
  }
}
if (o.deps && o.deps !== true) {
  deps = readJson(String(o.deps));
  if (!deps) console.error(`--deps: nao consegui ler ${o.deps}`);
  else {
    if (deps.semLockfile && deps.semLockfile.length) cap('supply-chain', `manifesto sem lockfile: ${deps.semLockfile.join(', ')}`);
    if (deps.inseguras && deps.inseguras.length) cap('supply-chain', `${deps.inseguras.length} dependencia(s) sem pinagem/origem insegura (*, latest, http://)`);
  }
}

const tetos = Object.fromEntries(Object.entries(caps).map(([k, v]) => [k, v.teto]));
const report = {
  data: new Date().toISOString(), duracaoMs: Date.now() - t0, modo, escala, totalArquivos: codeFiles.length, porExtensao: porExt, stacks,
  tetos, motivos: Object.fromEntries(Object.entries(caps).map(([k, v]) => [k, v.motivos])),
  etapas, segredos, debug, conflitos, configRisco, linksQuebrados, suspeitas, naoVerificado,
  arch: arch ? { arquivo: o.arch, ciclos: (arch.ciclos || []).length, duplicados: (arch.duplicados || []).length, hotspots: (arch.hotspots || []).slice(0, 5) } : undefined,
  deps: deps ? { arquivo: o.deps, semLockfile: deps.semLockfile, inseguras: deps.inseguras, installScripts: deps.installScripts } : undefined,
};
mkdir(path.dirname(outFile));
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));

const L = (s) => console.log(s);
L('\nBANCA-SELO AUDITORIA — checagens automaticas\n');
L(`escopo ........... ${modo} (${codeFiles.length} arquivo(s), escala ${escala})`);
L(`stacks ........... ${stacks.join(', ') || 'nenhuma reconhecida'}`);
L('');
for (const e of etapas) {
  L(`${(e.etapa + ' (' + e.stack + ')').padEnd(18, '.')} ${e.status}${e.comando ? '  [' + e.comando + (e.cache ? ', cache' : '') + ']' : ''}`);
  if (e.status === 'falhou' && e.saida) L(e.saida.split('\n').slice(-6).map((s) => '    | ' + s).join('\n'));
}
const show = (nome, arr, fmt) => L(`${nome.padEnd(18, '.')} ${arr.length ? arr.length + '\n' + arr.slice(0, 8).map((x) => '  ' + fmt(x)).join('\n') + (arr.length > 8 ? `\n  (+${arr.length - 8})` : '') : 'ok'}`);
L('');
show('segredos', segredos, (x) => `${x.at}  ${x.regra}`);
show('sobras de debug', debug, (x) => `${x.at}  ${x.regra}`);
show('conflitos', conflitos, (x) => x.at);
show('config de risco', configRisco, (x) => `${x.at}  ${x.regra}`);
show('links quebrados', linksQuebrados, (x) => `${x.at} -> ${x.link}`);
show('suspeitas', suspeitas, (x) => `${x.at}  ${x.regra}${x.entradaDoUsuario ? '  [entrada do usuario na linha]' : ''}`);
if (arch) L(`\narquitetura ...... ciclos ${(arch.ciclos || []).length}, duplicados ${(arch.duplicados || []).length}, hotspots ${(arch.hotspots || []).length}`);
if (deps) L(`supply-chain ..... sem lockfile ${(deps.semLockfile || []).length}, pinagem ${(deps.inseguras || []).length}, install scripts ${(deps.installScripts || []).length}`);
if (naoVerificado.length) L(`\nnao verificado ...\n${naoVerificado.map((x) => '  ' + x).join('\n')}`);
L('\nTETOS DE NOTA');
if (!Object.keys(caps).length) L('  nenhum — todas as checagens passaram');
for (const [k, v] of Object.entries(caps)) L(`  ${k} <= ${v.teto}\n${v.motivos.slice(0, 4).map((m) => '    - ' + m).join('\n')}`);
L(`\nrelatorio: ${path.relative(process.cwd(), outFile)}  (${((Date.now() - t0) / 1000).toFixed(1)} s)\n`);
process.exit(Object.keys(caps).length ? 1 : 0);
