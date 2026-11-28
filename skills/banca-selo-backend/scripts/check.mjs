#!/usr/bin/env node
// Checagens automaticas da banca-selo · backend. Rodar ANTES de dar nota.
//
//   node check.mjs                      # detecta a stack, roda o que o projeto ja tem, varre o diff
//   node check.mjs --base main          # diff contra o merge-base com main
//   node check.mjs --src src --full     # sem git ou varredura do projeto inteiro
//   node check.mjs --probe out/probe/compare.json --bench out/bench/after.json   # junta os tetos medidos
//
// Etapas (so o que o projeto ja tem configurado; nada e instalado). Rodam EM PARALELO:
//   testes, tipos, lint ...... scripts do package.json / pytest, mypy, ruff / go test, go vet / cargo test, clippy
//   audit .................... npm audit / pip-audit / govulncheck / cargo audit (cache de 24 h por lockfile)
//   varredura do diff ........ segredos, arquivos de credencial, sobras de debug, conflito de merge (tetos)
//                              SQL montado com string, catch vazio, HTTP/subprocess sem timeout, conexao por
//                              chamada, sleep bloqueante, CORS *, TLS desligado, eval/exec, TODO (suspeitas)
//
// Opcoes: --base <ref> (padrao HEAD), --src <pastas> (sem git), --full (varre tudo em --src),
//         --skip testes,tipos,lint,audit,varredura, --timeout <s> por comando (padrao 300),
//         --jobs <n> etapas ao mesmo tempo (padrao 3), --no-cache (refaz o audit),
//         --probe <compare.json> (quebra de contrato -> teto), --bench <bench.json> (notas medidas -> teto),
//         --mutacao <mutacao.json> (placar < 50% no codigo alterado -> teto em correcao),
//         --out <arquivo.json> (padrao out/check-backend.json)
//
// Saida: resumo no console + JSON. Falha automatica limita a nota do criterio (6, ou a nota medida do bench).
// "nao-configurado" NUNCA conta como passou. Codigo de saida 1 se algum criterio ficou limitado.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { args, list, mkdir, exists, readJson, readText, tail, run, runAsync, has, gitInfo, changes, ignored, walk, SECRETS, PLACEHOLDER, fingerprint } from './_lib.mjs';

const t0 = Date.now();
const o = args();
const skip = new Set(list(o.skip, []));
const base = o.base && o.base !== true ? String(o.base) : 'HEAD';
const timeout = (Number(o.timeout) || 300) * 1000;
const jobs = Math.max(1, Number(o.jobs) || 3);
const outFile = path.resolve(o.out && o.out !== true ? o.out : 'out/check-backend.json');
const cacheDir = path.join(path.dirname(outFile), '.cache');

// ---------- deteccao da stack ----------
const pkg = readJson('package.json');
const stacks = [];
if (pkg) stacks.push('node');
if (exists('pyproject.toml') || exists('requirements.txt') || exists('setup.py') || exists('Pipfile') || exists('setup.cfg')) stacks.push('python');
if (exists('go.mod')) stacks.push('go');
if (exists('Cargo.toml')) stacks.push('rust');

const pm = exists('pnpm-lock.yaml') ? 'pnpm' : exists('yarn.lock') ? 'yarn' : exists('bun.lockb') || exists('bun.lock') ? 'bun' : 'npm';
const npmScript = (names) => {
  const s = (pkg && pkg.scripts) || {};
  const n = names.find((k) => s[k] && !/no test specified/.test(s[k]));
  return n ? { cmd: pm, args: ['run', n], label: `${pm} run ${n}` } : null;
};

// Python: um processo so para descobrir o interpretador e os modulos (antes: 1 processo por modulo)
let py = null, pyMods = {};
if (stacks.includes('python')) {
  for (const c of ['python', 'python3', 'py']) {
    if (!has(c)) continue;
    const r = run(c, ['-c', 'import importlib.util as u,json;print(json.dumps({m:bool(u.find_spec(m)) for m in ["pytest","mypy","ruff","flake8"]}))']);
    if (r.code === 0) { try { pyMods = JSON.parse(r.out.trim().split(/\r?\n/).pop()); py = c; break; } catch {} }
  }
}
const pyproject = readText('pyproject.toml'), setupCfg = readText('setup.cfg'), toxIni = readText('tox.ini');

// pytest: respeita a configuracao do projeto; sem configuracao, roda so a pasta de testes
// (scripts test_*.py soltos na raiz costumam ser E2E que exigem servidor no ar).
function pytestCmd() {
  if (!py || !pyMods.pytest) return null;
  const base = ['-m', 'pytest', '-q', '--maxfail=5', '-p', 'no:cacheprovider', '--no-header'];
  const cfg = exists('pytest.ini') || /\[tool\.pytest/.test(pyproject) || /\[tool:pytest\]/.test(setupCfg) || /\[pytest\]/.test(toxIni);
  if (cfg) return { cmd: py, args: base, label: 'pytest (config do projeto)' };
  const dir = ['tests', 'test'].find((d) => exists(d) && fs.statSync(d).isDirectory());
  if (dir) {
    const soltos = fs.readdirSync('.').filter((f) => /^test_.*\.py$|_test\.py$/.test(f)).length;
    return { cmd: py, args: [...base, dir], label: `pytest ${dir}`, nota: soltos ? `${soltos} test_*.py na raiz fora da execucao (sem pytest.ini/testpaths; costumam ser E2E)` : undefined };
  }
  if (fs.readdirSync('.').some((f) => /^test_.*\.py$|_test\.py$/.test(f))) return { cmd: py, args: base, label: 'pytest' };
  return null;
}

// audit com cache de 24 h pela hash do lockfile (audit e lento e depende de rede)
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

// ---------- etapas ----------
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

// Rust/Go compilam no mesmo diretorio de build: em paralelo um trava o outro. Lá, 1 por vez.
const paralelo = stacks.some((s) => s === 'rust' || s === 'go') ? 1 : jobs;
console.error(`\nBANCA-SELO BACKEND — rodando ${plano.filter((p) => p.c && !skip.has(p.etapa)).length} etapa(s), ${paralelo} por vez\n`);

async function rodar({ etapa: nome, stack, c: c0 }) {
  let c = c0;
  if (skip.has(nome)) return { etapa: nome, stack, comando: c ? c.label : null, status: 'pulado' };
  if (!c) return { etapa: nome, stack, comando: null, status: 'nao-configurado' };
  // testes/tipos/lint: mesmo codigo (impressao digital) e mesmo comando = mesmo resultado.
  // No ciclo o check roda 2-3x seguidas sem mudar codigo (antes/depois do probe e do bench).
  if (!c.cache && !o['no-cache'] && nome !== 'audit') {
    const fp = (rodar.fp ||= fingerprint(list(o.src, ['.'])));
    const f = path.join(cacheDir, `etapa-${crypto.createHash('sha1').update(fp + stack + c.label).digest('hex').slice(0, 16)}.json`);
    const hit = readJson(f);
    if (hit && Date.now() - hit.t < 864e5) c = { ...c, cache: hit };
    else c = { ...c, salvarCache: f };
  }
  if (c.cache) { console.error(`  ${nome} (${stack}): ${c.label} ... ${c.cache.status} (cache: codigo igual ao da ultima execucao)`); return { etapa: nome, stack, comando: c.label, status: c.cache.status, cache: true, extra: c.cache.extra, saida: c.cache.saida, nota: c.nota }; }
  const r = await runAsync(c.cmd, c.args, { timeout });
  let status = r.code === 0 ? 'passou' : 'falhou';
  if (r.naoAchou && !r.timeout) status = 'nao-configurado';
  if (c.interpret && !r.timeout) status = c.interpret(r, status);
  if (/pytest/.test(c.label) && r.code === 5) status = 'nao-configurado'; // nenhum teste coletado
  const res = { etapa: nome, stack, comando: c.label, status, ms: r.ms, timeout: r.timeout || undefined, saida: status === 'passou' ? undefined : tail(r.out), extra: c.extra && c.extra(r), nota: c.nota };
  console.error(`  ${nome} (${stack}): ${c.label} ... ${status}${r.timeout ? ' (estourou ' + timeout / 1000 + ' s)' : ''} (${(r.ms / 1000).toFixed(1)} s)`);
  if (c.salvarCache && !r.timeout && (status === 'passou' || status === 'falhou')) { mkdir(cacheDir); fs.writeFileSync(c.salvarCache, JSON.stringify({ t: Date.now(), status, extra: res.extra, saida: res.saida })); }
  return res;
}
const etapas = new Array(plano.length);
let prox = 0;
await Promise.all(Array.from({ length: Math.min(paralelo, plano.length) }, async () => { while (prox < plano.length) { const i = prox++; etapas[i] = await rodar(plano[i]); } }));

if (!stacks.length) console.error('  nenhuma stack reconhecida (package.json, pyproject.toml, requirements.txt, go.mod, Cargo.toml). So a varredura roda.');

// ---------- varredura do codigo ----------
const CODE = /\.(m?[jt]sx?|cjs|cts|mts|py|go|rs|rb|php|java|kt|cs|sql|ya?ml|toml|ini|cfg|conf|properties|sh|ps1|tf)$|(^|[\\/])\.env(\.[\w.-]+)?$/i;
const TEST = /(^|[\\/])(tests?|__tests__|spec|fixtures?|testdata)[\\/]|\.(test|spec)\.[a-z]+$|(^|[\\/])test_[^\\/]+\.py$|_test\.(py|go)$/i;
const ENV_OK = /\.env\.(example|sample|template|dist)$/i;
// arquivos que guardam credencial pelo proprio nome
const CRED_FILE = /(^|[\\/])(client_secret[^\\/]*\.json|credentials?\.json|service[-_]?account[^\\/]*\.json|token\.json|[^\\/]*\.pem|[^\\/]*\.p12|[^\\/]*\.pfx|id_(rsa|ed25519|ecdsa)|\.npmrc|\.pypirc|cookies\.txt|\.netrc)$/i;
const MAX_BYTES = 1024 * 1024; // arquivo > 1 MB: gerado/minificado, fora da varredura

// Segredos: so padroes de alta precisao. O valor NUNCA vai para a saida.
// padroes de segredo: em _lib.mjs (o bench tambem usa no log do servidor)

const DEBUG = [
  ['console.log', /^\s*console\.(log|debug|dir|trace)\(/, /\.(m?[jt]sx?|cjs|cts|mts)$/i],
  ['debugger', /^\s*debugger\s*;?\s*$/, /\.(m?[jt]sx?|cjs|cts|mts)$/i],
  ['print()', /^\s*print\(/, /\.py$/i],
  ['breakpoint/pdb', /^\s*(breakpoint\(\)|import i?pdb|i?pdb\.set_trace\(\))/, /\.py$/i],
  ['fmt.Println', /^\s*fmt\.Print(ln|f)?\(/, /\.go$/i],
  ['dbg!', /\bdbg!\(/, /\.rs$/i],
  ['var_dump/dd', /^\s*(var_dump|dd|dump)\(/, /\.php$/i],
];
// CLI/script: saida no console e o produto, nao sobra de debug (vira suspeita, nao teto)
const CLI = /\bargparse\b|\bimport click\b|\bimport typer\b|\bsys\.argv\b|\bcommander\b|\byargs\b|process\.argv|^#!/m;
// script rodado direto (__main__) que NAO sobe servidor tambem e CLI: o print e a saida pro usuario
const MAIN = /^if __name__ == ["']__main__["']\s*:/m;
const SERVIDOR = /serve_forever|HTTPServer|TCPServer|\.listen\(|app\.run\(|uvicorn|createServer|gunicorn|web\.run_app/;
const ehScriptCli = (txt) => CLI.test(txt.slice(0, 4000)) || (MAIN.test(txt) && !SERVIDOR.test(txt));
const CLI_PATH = /(^|[\\/])(bin|scripts?|cli|cmd|tools?)[\\/]/i;
const CONFLICT = /^(<{7}|>{7})( |$)|^={7}$/;

const SUSPEITAS = [
  ['sql-montado-com-string', /\b(SELECT|INSERT|UPDATE|DELETE)\b[^;\n]*(\$\{|["'`]\s*\+\s*\w|\bf["']|%\s*\(|\.format\()/i],
  ['catch-vazio', /catch\s*(\([^)]*\))?\s*\{\s*\}|except(\s+[\w.,() ]+)?\s*:\s*pass\b|if err != nil \{\s*\}/],
  ['http-sem-timeout', /\brequests\.(get|post|put|patch|delete|head|request)\((?![^)]*timeout)|\bhttpx\.(get|post|put|patch|delete)\((?![^)]*timeout)|\burlopen\((?![^)]*timeout)|\bhttp\.Get\(|\bhttp\.DefaultClient\b/],
  ['subprocess-sem-timeout', /\bsubprocess\.(run|call|check_call|check_output)\((?![^)]*timeout)|\bexecSync\((?![^)]*timeout)|\bspawnSync\((?![^)]*timeout)/],
  ['conexao-por-chamada', /\b(psycopg2?|pymysql|MySQLdb|mysql\.connector|sqlite3|pymongo\.MongoClient|redis\.Redis)\.?(connect)?\(|\bnew (PrismaClient|Pool|MongoClient|Redis)\(|\bcreateConnection\(|keepAlive\s*:\s*false|requests\.Session\(\)/],
  ['sleep-bloqueante', /\btime\.sleep\(|\bAtomics\.wait\(|\bthread::sleep\(|\bTime\.sleep\b/],
  ['todo-novo', /\b(TODO|FIXME|XXX|HACK)\b/],
  ['cors-aberto', /Access-Control-Allow-Origin['"]?\s*[,:]\s*['"]\*['"]|cors\(\s*\)|origins?\s*[:=]\s*\[?\s*['"]\*['"]/i],
  ['verificacao-tls-desligada', /verify\s*=\s*False|rejectUnauthorized\s*:\s*false|InsecureSkipVerify\s*:\s*true|NODE_TLS_REJECT_UNAUTHORIZED/],
  ['eval/exec', /(?<![\w.])(eval|exec)\(|new Function\(|child_process.*exec\(|shell\s*=\s*True/],
  // "sempre investigar" (Sentry security-review / OWASP): desserializacao insegura, XSS e comando
  ['desserializacao-insegura', /\bpickle\.loads?\(|\byaml\.load\((?![^)]*SafeLoader)|\bunserialize\(|\bObjectInputStream\b|\bmarshal\.loads\(/],
  ['xss-html-cru', /\.innerHTML\s*=(?!\s*["'`][^"'`$]*["'`]\s*;?\s*$)|dangerouslySetInnerHTML|\bv-html=|\|\s*safe\b|\bmark_safe\(|autoescape\s+off/],
  ['comando-montado', /\bos\.system\(|\bos\.popen\(|\bRuntime\.getRuntime\(\)\.exec\(|\bexec\.Command\("(sh|bash|cmd)"/],
  ['caminho-de-arquivo-do-usuario', /\b(open|readFile|readFileSync|createReadStream|send_file|sendFile)\([^)]*\b(req|request)\.(query|params|body|args|GET|POST|files)/],
];
// Entrada controlada pelo atacante na mesma linha: a suspeita sobe de prioridade (o avaliador
// rastreia o fluxo; config, env e constantes NAO sao entrada do atacante).
const ENTRADA = /\b(req|request)\.(query|params|body|args|form|json|GET|POST|headers|cookies|files|data)\b|\binput\(|\bsys\.argv\b|\bprocess\.argv\b|\bctx\.(query|params|request)\b|\bc\.(Query|Param|PostForm)\(/;

let modo, arquivos, linhas = new Map(), novos = new Set(), gitOk = false;
const info = o.full ? null : gitInfo(base);
if (info && info.erro) { console.error(`\n${info.erro}. Use um ref valido (ex.: --base main) ou --full.\n`); process.exit(2); }
if (info) {
  gitOk = true;
  const ch = changes(info);
  arquivos = ch.arquivos; linhas = ch.linhas; novos = ch.novos;
  modo = info.semCommit ? 'repo sem commit (tudo e novo)' : base === 'HEAD' ? 'diff contra HEAD' : `diff contra merge-base com ${base}`;
} else { modo = o.full ? 'projeto inteiro (--full)' : 'projeto inteiro (sem git)'; arquivos = walk(list(o.src, ['.'])); }
const varrer = arquivos.filter((f) => (CODE.test(f) || CRED_FILE.test(f)) && !/(^|[\\/])(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|poetry\.lock|Cargo\.lock|go\.sum)$/.test(f));

const segredos = [], debug = [], conflitos = [], suspeitas = [];
let adicionadas = 0;
if (!skip.has('varredura')) {
  // .env e arquivos de credencial: problema e estar fora do .gitignore (o conteudo nao e lido)
  const sens = varrer.filter((f) => (/(^|[\\/])\.env/i.test(f) && !ENV_OK.test(f)) || CRED_FILE.test(f));
  const ign = gitOk ? ignored(sens) : new Set();
  const gi = readText('.gitignore');
  for (const f of sens) {
    const ok = gitOk ? ign.has(path.normalize(f)) : new RegExp('^\\s*/?' + path.basename(f).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$', 'm').test(gi);
    if (!ok) segredos.push({ at: f, regra: CRED_FILE.test(f) ? 'arquivo-de-credencial-fora-do-gitignore' : 'arquivo-.env-fora-do-gitignore' });
  }
  for (const f of varrer) {
    if (sens.includes(f)) continue;
    let st; try { st = fs.statSync(f); } catch { continue; }
    if (st.size > MAX_BYTES) continue;
    const novas = novos.has(f) || !gitOk ? null : linhas.get(f) || new Set();
    if (novas && !novas.size) continue; // nada adicionado neste arquivo
    const txt = readText(f);
    if (txt.includes('\u0000')) continue; // binario
    const ehTeste = TEST.test(f), ehCli = CLI_PATH.test(f) || ehScriptCli(txt);
    const limpa = (l) => (SECRETS.some(([, re]) => re.test(l)) ? '(linha omitida: parece ter segredo)' : l.trim().slice(0, 120));
    const ls = txt.split(/\r?\n/);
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
      const ok = /banca:ok|contrato:ok/.test(l); // contrato:ok = marcador do nome antigo, ainda aceito
      if (!ehTeste && !ok && !/\b(noqa|eslint-disable|nolint)\b/.test(l)) for (const [regra, re, ext] of DEBUG) if (ext.test(f) && re.test(l)) {
        (ehCli ? suspeitas : debug).push({ at, regra: ehCli ? `saida-no-console (${regra}, arquivo de CLI)` : regra, linha: limpa(l) }); break;
      }
      if (!ok) for (const [regra, re] of SUSPEITAS) if (re.test(l) && !(regra === 'eval/exec' && /\.(ya?ml|toml|ini|cfg)$/i.test(f)) && !(ehTeste && /sleep|conexao/.test(regra))) {
        suspeitas.push({ at, regra, linha: limpa(l), ...(ENTRADA.test(l) ? { entradaDoUsuario: true } : {}) });
      }
    }
    adicionadas += idx.length;
    // arquivo enorme recebendo mais codigo: cada mudanca fica mais cara de revisar (Addy Osmani: ~1000 linhas)
    if (ls.length > 1000 && !ehTeste) suspeitas.push({ at: f, regra: 'arquivo-grande', linha: `${ls.length} linhas; o diff acrescentou ${idx.length}` });
  }
  if (adicionadas > 500) suspeitas.push({ at: '(diff)', regra: 'mudanca-grande', linha: `${adicionadas} linhas adicionadas: dividir em mudancas menores facilita revisar (refatoracao separada de funcionalidade)` });
  // entrada do usuario primeiro: e o que o avaliador precisa rastrear antes
  suspeitas.sort((a, b) => (b.entradaDoUsuario ? 1 : 0) - (a.entradaDoUsuario ? 1 : 0));
}

// ---------- tetos de nota ----------
const caps = {}; // criterio -> { teto, motivos[] }
const cap = (crit, motivo, teto = 6) => { const c = (caps[crit] ||= { teto, motivos: [] }); c.teto = Math.min(c.teto, teto); c.motivos.push(motivo); };
const naoVerificado = [];
for (const e of etapas) {
  const tag = `${e.etapa} (${e.stack})`;
  if (e.status === 'falhou') {
    if (e.etapa === 'testes') cap('correcao', `${tag}: ${e.timeout ? 'estourou o tempo' : 'falhou'}`);
    if (e.etapa === 'tipos') { cap('correcao', `${tag}: erro de tipo`); cap('manutencao', `${tag}: erro de tipo`); }
    if (e.etapa === 'lint') cap('manutencao', `${tag}: lint falhou`);
    if (e.etapa === 'audit') cap('seguranca', `${tag}: dependencia com vulnerabilidade alta/critica`);
  }
  if (e.status === 'nao-verificado') naoVerificado.push(`${tag}: nao deu para verificar (offline?)`);
  if (e.status === 'pulado') naoVerificado.push(`${tag}: pulado com --skip`);
  if (e.nota) naoVerificado.push(`${tag}: ${e.nota}`);
}
const testes = etapas.filter((e) => e.etapa === 'testes');
if (stacks.length && !skip.has('testes') && !testes.some((e) => e.status === 'passou' || e.status === 'falhou')) cap('correcao', 'nenhum teste configurado: correcao nao verificada');
if (segredos.length) cap('seguranca', `${segredos.length} segredo(s)/credencial(is) exposto(s)`);
if (debug.length) cap('manutencao', `${debug.length} sobra(s) de debug`);
if (debug.some((d) => /console\.log|print|fmt\.Print/.test(d.regra))) cap('observabilidade', 'saida de debug no lugar de log estruturado');
if (conflitos.length) { cap('correcao', `${conflitos.length} marcador(es) de conflito de merge`); cap('manutencao', 'conflito de merge nao resolvido'); }

// probe --compare: quebra de contrato
let probe = null;
if (o.probe && o.probe !== true) {
  probe = readJson(String(o.probe));
  if (!probe) console.error(`--probe: nao consegui ler ${o.probe}`);
  else {
    if (probe.quebras) cap('contrato', `${probe.quebras} quebra(s) no probe --compare (confirme se foram pedidas)`);
    for (const d of probe.defeitos || []) {
      if (d.tipo === 'erro-com-status-200') cap('contrato', `${d.rota}: status 200 com "error" no corpo (cliente acha que deu certo)`);
      else suspeitas.push({ at: d.rota || '(api)', regra: `contrato: ${d.tipo}`, linha: d.detalhe });
    }
  }
}
// mutate.mjs: os testes pegam uma regressao no codigo alterado?
let mutacao = null;
if (o.mutacao && o.mutacao !== true) {
  mutacao = readJson(String(o.mutacao));
  if (!mutacao) console.error(`--mutacao: nao consegui ler ${o.mutacao}`);
  else if (mutacao.placar != null && mutacao.total >= 3 && mutacao.placar < 50) cap('correcao', `mutacao: so ${mutacao.placar}% das mudancas no codigo alterado sao pegas pelos testes (${mutacao.vivos.length} vivo(s): ${mutacao.vivos.slice(0, 3).map((v) => `${v.arquivo}:${v.linha} ${v.de}->${v.para}`).join(', ')})`);
  else if (mutacao.placar != null && mutacao.placar < 80) suspeitas.push({ at: '(mutacao)', regra: 'mutantes-vivos', linha: `${mutacao.placar}% pegos; vivos: ${mutacao.vivos.map((v) => `${v.arquivo}:${v.linha}`).join(', ')}` });
}
// bench: notas medidas viram teto direto (desempenho e conectividade-recursos)
let bench = null;
if (o.bench && o.bench !== true) {
  bench = readJson(String(o.bench));
  if (!bench || !bench.notas) console.error(`--bench: nao consegui ler ${o.bench}`);
  else for (const crit of ['desempenho', 'conectividade-recursos', 'console']) {
    const n = bench.notas[crit];
    if (n && n.nota == null) naoVerificado.push(`${crit}: ${n.motivos[0]}`);
    if (n && n.nota != null && n.nota < 10) cap(crit, `medido no bench: ${n.motivos.join('; ') || 'nota ' + n.nota}`, n.nota);
  }
  if (bench && bench.regressao) cap('desempenho', `regressao no bench --compare: ${bench.regressao}`, 6);
}

const tetos = Object.fromEntries(Object.entries(caps).map(([k, v]) => [k, v.teto]));
const report = {
  data: new Date().toISOString(), duracaoMs: Date.now() - t0, stacks, modo, arquivosVarridos: varrer.length,
  tetos, motivos: Object.fromEntries(Object.entries(caps).map(([k, v]) => [k, v.motivos])),
  etapas, segredos, debug, conflitos, suspeitas, naoVerificado,
  probe: probe ? { arquivo: o.probe, quebras: probe.quebras, defeitos: probe.defeitos } : undefined,
  mutacao: mutacao ? { arquivo: o.mutacao, placar: mutacao.placar, total: mutacao.total, vivos: mutacao.vivos } : undefined,
  bench: bench && bench.notas ? { arquivo: o.bench, notas: Object.fromEntries(Object.entries(bench.notas).map(([k, v]) => [k, v.nota])) } : undefined,
};
mkdir(path.dirname(outFile));
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));

// ---------- resumo ----------
const L = (s) => console.log(s);
L('\nBANCA-SELO BACKEND — checagens automaticas\n');
L(`stack ............ ${stacks.join(', ') || 'nao reconhecida'}`);
L(`varredura ........ ${modo}, ${varrer.length} arquivo(s)`);
L('');
for (const e of etapas) {
  L(`${(e.etapa + ' (' + e.stack + ')').padEnd(18, '.')} ${e.status}${e.comando ? '  [' + e.comando + (e.cache ? ', cache' : '') + ']' : ''}`);
  if (e.status === 'falhou' && e.saida) L(e.saida.split('\n').slice(-8).map((s) => '    | ' + s).join('\n'));
}
const show = (nome, arr, fmt) => L(`${nome.padEnd(18, '.')} ${arr.length ? arr.length + '\n' + arr.slice(0, 10).map((x) => '  ' + fmt(x)).join('\n') + (arr.length > 10 ? `\n  (+${arr.length - 10})` : '') : 'ok'}`);
L('');
show('segredos', segredos, (x) => `${x.at}  ${x.regra}  (valor omitido)`);
show('sobras de debug', debug, (x) => `${x.at}  ${x.regra}`);
show('conflito de merge', conflitos, (x) => x.at);
show('suspeitas', suspeitas, (x) => `${x.at}  ${x.regra}${x.entradaDoUsuario ? '  [entrada do usuario na linha]' : ''}`);
if (suspeitas.length) L('  (suspeitas nao limitam nota: o avaliador decide se procedem; falso positivo: comentario "banca:ok" na linha)');
if (bench && bench.notas) L(`\nbench ............ ${Object.entries(bench.notas).map(([k, v]) => `${k} ${v.nota ?? 'nao medido'}`).join(', ')}`);
if (probe) L(`probe ............ ${probe.quebras} quebra(s) de contrato${(probe.defeitos || []).length ? `, ${probe.defeitos.length} defeito(s) de contrato` : ""}`);
if (mutacao) L(`mutacao .......... ${mutacao.placar == null ? "nada para mutar" : `${mutacao.placar}% (${mutacao.mortos} de ${mutacao.total} pegos pelos testes)`}`);
if (naoVerificado.length) L(`\nnao verificado ...\n${naoVerificado.map((x) => '  ' + x).join('\n')}`);
L('\nTETOS DE NOTA');
if (!Object.keys(caps).length) L('  nenhum — todas as checagens passaram');
for (const [k, v] of Object.entries(caps)) L(`  ${k} <= ${v.teto}\n${v.motivos.slice(0, 4).map((m) => '    - ' + m).join('\n')}${v.motivos.length > 4 ? `\n    (+${v.motivos.length - 4})` : ''}`);
L(`\nrelatorio: ${path.relative(process.cwd(), outFile)}  (${((Date.now() - t0) / 1000).toFixed(1)} s)\n`);
process.exit(Object.keys(caps).length ? 1 : 0);
