#!/usr/bin/env node
// Auditoria de cadeia de suprimentos (supply chain) e dependencias.
// Offline-first, zero dependencias: confere lockfiles, pinagem, origens inseguras e scripts de install.
//
//   node deps.mjs

import path from 'node:path';
import fs from 'node:fs';
import { args, exists, mkdir, readJson, readText } from './_lib.mjs';

const o = args();
const outFile = path.resolve(o.out && o.out !== true ? o.out : 'out/audit-deps.json');

const semLockfile = [];
const inseguras = [];
const installScripts = [];
const ecossistemas = [];

// 1. Node.js
const pkg = readJson('package.json');
if (pkg) {
  ecossistemas.push('node');
  const temLock = exists('package-lock.json') || exists('npm-shrinkwrap.json') || exists('pnpm-lock.yaml') || exists('yarn.lock') || exists('bun.lockb') || exists('bun.lock');
  const temDeps = Object.keys(pkg.dependencies || {}).length + Object.keys(pkg.devDependencies || {}).length > 0;
  if (temDeps && !temLock) semLockfile.push('node (package.json sem lockfile)');

  for (const sec of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    for (const [nome, ver] of Object.entries(pkg[sec] || {})) {
      const v = String(ver).trim();
      if (v === '*' || /^latest$/i.test(v) || /^http:\/\//i.test(v) || (/^(git\+|github:|https?:\/\/)/.test(v) && !/#[0-9a-f]{7,40}$/i.test(v))) {
        inseguras.push({ ecossistema: 'node', pacote: nome, spec: v, motivo: 'versao solta ou origem mutavel/http' });
      }
    }
  }

  for (const hook of ['preinstall', 'install', 'postinstall', 'prepare']) {
    if (pkg.scripts && pkg.scripts[hook]) {
      installScripts.push({ origem: 'package.json', hook, cmd: String(pkg.scripts[hook]).slice(0, 120) });
    }
  }
  const lock = readJson('package-lock.json');
  if (lock && lock.packages) {
    for (const [k, meta] of Object.entries(lock.packages)) {
      if (!k || !meta || !meta.hasInstallScript) continue;
      installScripts.push({ origem: k, hook: 'hasInstallScript', cmd: '(definido no pacote instalado)' });
    }
  }
}

// 2. Python
const reqs = ['requirements.txt', 'requirements-dev.txt', 'pyproject.toml', 'setup.py', 'Pipfile'].filter(exists);
if (reqs.length) {
  ecossistemas.push('python');
  const temLockPy = exists('uv.lock') || exists('poetry.lock') || exists('Pipfile.lock') || exists('requirements.lock');
  if ((exists('pyproject.toml') || exists('Pipfile')) && !temLockPy && !exists('requirements.txt')) {
    semLockfile.push('python (pyproject.toml/Pipfile sem lockfile)');
  }
  for (const f of ['requirements.txt', 'requirements-dev.txt'].filter(exists)) {
    readText(f).split(/\r?\n/).forEach((raw, i) => {
      const l = raw.replace(/#.*$/, '').trim();
      if (!l || l.startsWith('-')) return;
      if (/^http:\/\//i.test(l) || (/git\+/.test(l) && !/@[0-9a-f]{7,40}\b/i.test(l))) {
        inseguras.push({ ecossistema: 'python', pacote: `${f}:${i + 1}`, spec: l, motivo: 'origem http ou git sem hash fixo' });
      }
    });
  }
}

// 3. Go
if (exists('go.mod')) {
  ecossistemas.push('go');
  const gm = readText('go.mod');
  const temRequire = /^\s*require\b/m.test(gm);
  if (temRequire && !exists('go.sum')) semLockfile.push('go (go.mod com require sem go.sum)');
}

// 4. Rust
if (exists('Cargo.toml')) {
  ecossistemas.push('rust');
  const ct = readText('Cargo.toml');
  if (/\[dependencies\]/.test(ct) && !exists('Cargo.lock')) semLockfile.push('rust (Cargo.toml sem Cargo.lock)');
  ct.split(/\r?\n/).forEach((raw, i) => {
    const l = raw.trim();
    if (/^\w[\w-]*\s*=\s*["']\*["']/.test(l) || /git\s*=\s*["']http:\/\//i.test(l)) {
      inseguras.push({ ecossistema: 'rust', pacote: `Cargo.toml:${i + 1}`, spec: l, motivo: 'versao * ou git http://' });
    }
  });
}

const report = { data: new Date().toISOString(), ecossistemas, semLockfile, inseguras, installScripts: installScripts.slice(0, 30) };
mkdir(path.dirname(outFile));
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));

const L = (s) => console.log(s);
L('\nBANCA-SELO AUDITORIA — cadeia de suprimentos\n');
L(`ecossistemas ..... ${ecossistemas.join(', ') || 'nenhum manifesto encontrado'}`);
L(`sem lockfile ..... ${semLockfile.length ? semLockfile.join('; ') : 'ok'}`);
L(`pinagem/origem ... ${inseguras.length ? inseguras.length + ' problema(s)' : 'ok'}`);
inseguras.slice(0, 8).forEach((x) => L(`  ${x.ecossistema}: ${x.pacote} (${x.spec}) — ${x.motivo}`));
L(`install scripts .. ${installScripts.length}`);
installScripts.slice(0, 5).forEach((x) => L(`  ${x.origem} [${x.hook}]`));
L(`\nrelatorio: ${path.relative(process.cwd(), outFile)}\n`);
process.exit(semLockfile.length || inseguras.length ? 1 : 0);
