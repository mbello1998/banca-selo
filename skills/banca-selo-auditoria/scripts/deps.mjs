#!/usr/bin/env node
// Auditoria de cadeia de suprimentos (supply chain) e dependencias.
// Offline, zero dependencias: confere lockfiles, pinagem, origens inseguras e scripts de install
// na raiz e em subprojetos (monorepo, ate 3 niveis). Lockfile de workspace na raiz cobre os filhos.
//
//   node deps.mjs [--out out/audit-deps.json]

import path from 'node:path';
import fs from 'node:fs';
import { args, mkdir, readJson, readText, walk } from './_lib.mjs';

process.on('uncaughtException', (e) => {
  console.error(`\ndeps.mjs: erro inesperado: ${(e && e.stack) || e}\n`);
  process.exit(2);
});

const o = args();
const outFile = path.resolve(o.out && o.out !== true ? o.out : 'out/audit-deps.json');

const semLockfile = [],
  inseguras = [],
  installScripts = [],
  naoVerificado = [];
const ecossistemas = new Set();

const MANIF =
  /^(package\.json|pyproject\.toml|requirements(-[\w-]+)?\.txt|Pipfile|setup\.py|go\.mod|Cargo\.toml|composer\.json|Gemfile|Package\.swift|pom\.xml|build\.gradle(\.kts)?)$/i;
const pastas = [
  ...new Set([
    '.',
    ...walk(['.'])
      .filter((f) => MANIF.test(path.basename(f)))
      .map((f) => path.dirname(f))
      .filter((d) => d.split(/[\\/]/).length <= 3),
  ]),
];
// lockfile na pasta ou em qualquer pasta acima ate a raiz (workspace)
const acima = (dir, nomes) => {
  for (let d = dir; ; d = path.dirname(d)) {
    const f = nomes.map((n) => path.join(d, n)).find((x) => fs.existsSync(x));
    if (f) return f;
    if (d === '.' || d === path.dirname(d)) return null;
  }
};
const nome = (dir, f) => (dir === '.' ? f : `${dir.replace(/\\/g, '/')}/${f}`);

for (const dir of pastas) {
  const P = (f) => path.join(dir, f),
    ex = (f) => fs.existsSync(P(f));

  // Node
  const pkg = readJson(P('package.json'));
  if (pkg) {
    ecossistemas.add('node');
    const temDeps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies }).length > 0;
    const lockF = acima(dir, ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock']);
    if (temDeps && !lockF) semLockfile.push(`node (${nome(dir, 'package.json')} sem lockfile)`);
    for (const sec of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      for (const [pac, ver] of Object.entries(pkg[sec] || {})) {
        const v = String(ver).trim();
        if (
          v === '*' ||
          v === '' ||
          /^latest$/i.test(v) ||
          /^http:\/\//i.test(v) ||
          (/^(git\+|git:|github:|https?:\/\/)/.test(v) && !/#[0-9a-f]{7,40}$/i.test(v))
        ) {
          inseguras.push({ ecossistema: 'node', pacote: `${nome(dir, 'package.json')}: ${pac}`, spec: v, motivo: 'versao solta ou origem mutavel/http' });
        }
      }
    }
    for (const hook of ['preinstall', 'install', 'postinstall', 'prepare']) {
      if (pkg.scripts && pkg.scripts[hook]) installScripts.push({ origem: nome(dir, 'package.json'), hook, cmd: String(pkg.scripts[hook]).slice(0, 120) });
    }
    const lock = lockF && /package-lock\.json$/.test(lockF) ? readJson(lockF) : null;
    if (lock && lock.packages && dir === path.dirname(lockF)) {
      for (const [k, meta] of Object.entries(lock.packages))
        if (k && meta && meta.hasInstallScript) installScripts.push({ origem: k, hook: 'hasInstallScript', cmd: '(definido no pacote instalado)' });
      for (const [k, meta] of Object.entries(lock.packages))
        if (k && meta && meta.resolved && /^http:\/\//.test(meta.resolved))
          inseguras.push({ ecossistema: 'node', pacote: k, spec: meta.resolved, motivo: 'lockfile baixa por http://' });
    } else if (lockF && !/package-lock\.json$/.test(lockF) && temDeps)
      naoVerificado.push(`${path.basename(lockF)}: scripts de install dos pacotes nao lidos (so package-lock.json)`);
  }

  // Python
  const reqs = fs.readdirSync(dir).filter((f) => /^requirements(-[\w-]+)?\.txt$/i.test(f));
  if (reqs.length || ex('pyproject.toml') || ex('Pipfile') || ex('setup.py')) {
    ecossistemas.add('python');
    const lockPy = acima(dir, ['uv.lock', 'poetry.lock', 'Pipfile.lock', 'pdm.lock', 'requirements.lock']);
    let soltas = 0;
    for (const f of reqs) {
      readText(P(f))
        .split(/\r?\n/)
        .forEach((raw, i) => {
          const l = raw.replace(/\s+#.*$|^#.*$/, '').trim();
          if (!l || l.startsWith('-')) return;
          if (/^http:\/\//i.test(l) || (/git\+/.test(l) && !/@[0-9a-f]{7,40}\b/i.test(l)))
            inseguras.push({ ecossistema: 'python', pacote: `${nome(dir, f)}:${i + 1}`, spec: l, motivo: 'origem http ou git sem hash fixo' });
          else if (!/(===?|@\s*\S+:\/\/)/.test(l)) soltas++;
        });
    }
    // requirements.txt so serve de lockfile quando TODA linha esta fixa com ==
    if (!lockPy) {
      if (reqs.length && soltas) semLockfile.push(`python (${nome(dir, reqs[0])}: ${soltas} pacote(s) sem == e sem uv.lock/poetry.lock)`);
      else if (!reqs.length && (ex('pyproject.toml') || ex('Pipfile'))) {
        const temDepsPy = /^\s*dependencies\s*=\s*\[\s*["']|\[tool\.poetry\.dependencies\][\s\S]*?\n\s*\w+\s*=|\[packages\][\s\S]*?\n\s*\w+\s*=/m.test(
          readText(P('pyproject.toml')) + readText(P('Pipfile')),
        );
        if (temDepsPy) semLockfile.push(`python (${nome(dir, ex('pyproject.toml') ? 'pyproject.toml' : 'Pipfile')} sem lockfile)`);
      }
    }
  }

  // Go
  if (ex('go.mod')) {
    ecossistemas.add('go');
    if (/^\s*require\b/m.test(readText(P('go.mod'))) && !ex('go.sum')) semLockfile.push(`go (${nome(dir, 'go.mod')} com require sem go.sum)`);
  }

  // Rust
  if (ex('Cargo.toml')) {
    ecossistemas.add('rust');
    const ct = readText(P('Cargo.toml'));
    if (/\[(dev-|build-)?dependencies\][\s\S]*?\n\s*[\w-]+\s*=/.test(ct) && !acima(dir, ['Cargo.lock']))
      semLockfile.push(`rust (${nome(dir, 'Cargo.toml')} sem Cargo.lock)`);
    ct.split(/\r?\n/).forEach((raw, i) => {
      const l = raw.trim();
      if (
        /^[\w-]+\s*=\s*["']\*["']/.test(l) ||
        /version\s*=\s*["']\*["']/.test(l) ||
        /git\s*=\s*["']http:\/\//i.test(l) ||
        (/git\s*=/.test(l) && !/\b(rev|tag)\s*=/.test(l))
      ) {
        inseguras.push({ ecossistema: 'rust', pacote: `${nome(dir, 'Cargo.toml')}:${i + 1}`, spec: l, motivo: 'versao *, git http:// ou git sem rev/tag' });
      }
    });
  }

  // PHP
  const comp = readJson(P('composer.json'));
  if (comp) {
    ecossistemas.add('php');
    if (Object.keys({ ...comp.require, ...comp['require-dev'] }).filter((k) => !/^(php|ext-)/.test(k)).length && !acima(dir, ['composer.lock']))
      semLockfile.push(`php (${nome(dir, 'composer.json')} sem composer.lock)`);
    for (const [pac, v] of Object.entries({ ...comp.require, ...comp['require-dev'] }))
      if (/^(\*|dev-(master|main))$/.test(String(v)))
        inseguras.push({ ecossistema: 'php', pacote: `${nome(dir, 'composer.json')}: ${pac}`, spec: v, motivo: 'versao * ou branch mutavel' });
    for (const hook of ['pre-install-cmd', 'post-install-cmd', 'post-update-cmd', 'post-autoload-dump'])
      if (comp.scripts && comp.scripts[hook])
        installScripts.push({ origem: nome(dir, 'composer.json'), hook, cmd: String([].concat(comp.scripts[hook]).join(' && ')).slice(0, 120) });
  }

  // Ruby
  if (ex('Gemfile')) {
    ecossistemas.add('ruby');
    const gf = readText(P('Gemfile'));
    if (/^\s*gem\s+/m.test(gf) && !acima(dir, ['Gemfile.lock'])) semLockfile.push(`ruby (${nome(dir, 'Gemfile')} sem Gemfile.lock)`);
    gf.split(/\r?\n/).forEach((l, i) => {
      if (/git:\s*['"]http:\/\/|source\s+['"]http:\/\//.test(l) || (/(git|github):/.test(l) && !/\b(ref|tag):/.test(l)))
        inseguras.push({ ecossistema: 'ruby', pacote: `${nome(dir, 'Gemfile')}:${i + 1}`, spec: l.trim(), motivo: 'gem de git sem ref/tag ou source http://' });
    });
  }

  // Swift
  if (ex('Package.swift')) {
    ecossistemas.add('swift');
    if (/\.package\(/.test(readText(P('Package.swift'))) && !acima(dir, ['Package.resolved']))
      semLockfile.push(`swift (${nome(dir, 'Package.swift')} sem Package.resolved)`);
  }

  // JVM: Maven/Gradle nao tem lockfile por padrao -> nao verificado (nao e laudo limpo)
  if (ex('pom.xml') || ex('build.gradle') || ex('build.gradle.kts')) {
    ecossistemas.add('jvm');
    const g = readText(P('build.gradle')) + readText(P('build.gradle.kts')) + readText(P('pom.xml'));
    if (/[:"']\+["']|latest\.release|LATEST|RELEASE<\/version>/.test(g))
      inseguras.push({
        ecossistema: 'jvm',
        pacote: nome(dir, ex('pom.xml') ? 'pom.xml' : 'build.gradle'),
        spec: '+ / latest.release / LATEST',
        motivo: 'versao dinamica',
      });
    if ((ex('build.gradle') || ex('build.gradle.kts')) && !acima(dir, ['gradle.lockfile']))
      naoVerificado.push(`${nome(dir, 'build.gradle')}: sem gradle.lockfile (dependency locking desligado)`);
    if (ex('pom.xml')) naoVerificado.push(`${nome(dir, 'pom.xml')}: Maven nao tem lockfile; transitivas nao conferidas`);
  }
}

const report = {
  data: new Date().toISOString(),
  pastas,
  ecossistemas: [...ecossistemas],
  semLockfile,
  inseguras,
  installScripts: installScripts.slice(0, 30),
  totalInstallScripts: installScripts.length,
  naoVerificado,
};
mkdir(path.dirname(outFile));
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));

const L = (s) => console.log(s);
L('\nBANCA-SELO AUDITORIA — cadeia de suprimentos\n');
L(`ecossistemas ..... ${[...ecossistemas].join(', ') || 'nenhum manifesto encontrado'}${pastas.length > 1 ? `  (${pastas.length} pasta(s))` : ''}`);
L(`sem lockfile ..... ${semLockfile.length ? semLockfile.join('; ') : 'ok'}`);
L(`pinagem/origem ... ${inseguras.length ? inseguras.length + ' problema(s)' : 'ok'}`);
inseguras.slice(0, 8).forEach((x) => L(`  ${x.ecossistema}: ${x.pacote} (${x.spec}) — ${x.motivo}`));
L(`install scripts .. ${installScripts.length}`);
installScripts.slice(0, 5).forEach((x) => L(`  ${x.origem} [${x.hook}]`));
if (naoVerificado.length) L(`nao verificado ... \n${naoVerificado.map((x) => '  ' + x).join('\n')}`);
L(`\nrelatorio: ${path.relative(process.cwd(), outFile)}\n`);
process.exit(semLockfile.length || inseguras.length ? 1 : 0);
