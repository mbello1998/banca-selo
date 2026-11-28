#!/usr/bin/env node
// Mapa de arquitetura universal: grafo de imports, ciclos, fan-in/fan-out,
// hotspots do git (churn x tamanho x fix), duplicacao e deriva de casing.
//
//   node arch.mjs                  # gera out/audit-arch.json e out/audit-arch.mmd
//   node arch.mjs --src src        # escopo em pasta(s) especifica(s)

import fs from 'node:fs';
import path from 'node:path';
import { args, list, mkdir, readJson, readText, walk, git, gitInfo, TEST_FILE } from './_lib.mjs';

const o = args();
const roots = list(o.src, ['.']);
const outFile = path.resolve(o.out && o.out !== true ? o.out : 'out/audit-arch.json');
const mmdFile = outFile.replace(/\.json$/i, '') + '.mmd'; // --out sem .json nao sobrescreve o JSON

const SRC_EXT = /\.(m?[jt]sx?|cjs|cts|mts|py|go|rs|java|kt|cs|php|rb|swift|astro|vue|svelte)$/i;
const ENTRY = /(^|[\\/])(index|main|app|server|cli|mod|lib|__init__|manage|program)\.[a-z]+$|(^|[\\/])pages[\\/]|routes?[\\/]/i;

const files = walk(roots)
  .filter((f) => SRC_EXT.test(f))
  .map((f) => f.replace(/\\/g, '/'));
const fileSet = new Set(files);

// Resolver caminho de import relativo para arquivo conhecido
function resolveRel(from, spec) {
  if (!spec || (!spec.startsWith('.') && !spec.startsWith('/'))) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  const cands = [
    base,
    `${base}.js`,
    `${base}.mjs`,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.jsx`,
    `${base}.py`,
    `${base}.astro`,
    `${base}.vue`,
    `${base}/index.js`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
    `${base}/__init__.py`,
  ];
  return cands.find((c) => fileSet.has(c)) || null;
}

const adj = new Map(files.map((f) => [f, new Set()]));
const fanIn = new Map(files.map((f) => [f, 0]));
const locMap = new Map();
const gigantes = [];
const winMap = new Map(); // janela de 5 linhas normalizadas -> lista de { f, linha }
const camelSyms = new Set(),
  snakeSyms = new Set();

const RE_JS = /(?:import\s+(?:[\s\S]*?\s+from\s+)?|export\s+[\s\S]*?\s+from\s+|require\s*\(\s*)['"]([^'"]+)['"]/g;
const RE_PY = /^\s*(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/gm;
const RE_SYM_JS = /\bexport\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_]\w*)/g;
const RE_SYM_PY = /^def\s+([A-Za-z_]\w*)\s*\(/gm;
const RE_JAVA = /^\s*import\s+(?:static\s+)?([\w.]+?)(?:\.\*)?\s*;?\s*$/gm;
const RE_GO = /^\s*import\s*\(([\s\S]*?)\)|^\s*import\s+(?:[\w.]+\s+)?"([^"]+)"/gm;
const RE_RUST_MOD = /^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*;/gm;
const RE_RUST_USE = /\buse\s+crate::([\w:]+)/g;
const RE_PHP_REQ = /\b(?:require|include)(?:_once)?\s*\(?\s*(?:__DIR__\s*\.\s*)?['"]([^'"]+\.php)['"]/g;
const RE_PHP_USE = /^\s*use\s+([\w\\]+)(?:\s+as\s+\w+)?\s*;/gm;
const RE_RB = /\brequire_relative\s*\(?\s*['"]([^'"]+)['"]/g;
// linguagens com imports mapeados; o resto entra em grafoNaoCoberto (nunca vira "ciclos 0" calado)
const COM_GRAFO = /\.(m?[jt]sx?|cjs|cts|mts|astro|vue|svelte|py|go|rs|java|kt|php|rb)$/i;

// indices para resolver import por caminho de pacote
const porNome = new Map(); // nome sem extensao -> arquivos
for (const f of files) {
  const b = path.posix.basename(f).replace(/\.[^.]+$/, '');
  if (!porNome.has(b)) porNome.set(b, []);
  porNome.get(b).push(f);
}
const goPorPasta = new Map(); // pasta -> arquivos .go (sem _test)
for (const f of files)
  if (/\.go$/.test(f) && !/_test\.go$/.test(f)) {
    const d = path.posix.dirname(f);
    if (!goPorPasta.has(d)) goPorPasta.set(d, []);
    goPorPasta.get(d).push(f);
  }
const goMods = walk(roots)
  .map((f) => f.replace(/\\/g, '/'))
  .filter((f) => /(^|\/)go\.mod$/.test(f))
  .map((f) => ({ dir: path.posix.dirname(f), mod: (readText(f).match(/^module\s+(\S+)/m) || [])[1] }))
  .filter((x) => x.mod);
const psr4 = (() => {
  const c = readJson('composer.json'),
    m = (c && c.autoload && c.autoload['psr-4']) || {};
  return Object.entries(m).map(([ns, d]) => [ns.replace(/\\+$/, ''), String([].concat(d)[0]).replace(/\/$/, '')]);
})();

for (const f of files) {
  const txt = readText(f);
  if (!txt) continue;
  const ls = txt.split(/\r?\n/);
  locMap.set(f, ls.length);
  if (ls.length > 1000 && !TEST_FILE.test(f)) gigantes.push({ arquivo: f, linhas: ls.length });

  // Imports relativos JS/TS/Astro/Vue + Python relativo
  for (const m of txt.matchAll(RE_JS)) {
    const tgt = resolveRel(f, m[1]);
    if (tgt && tgt !== f) adj.get(f).add(tgt);
  }
  if (/\.py$/i.test(f)) {
    for (const m of txt.matchAll(RE_PY)) {
      const mod = (m[1] || m[2] || '').trim();
      if (mod.startsWith('.')) {
        const dots = mod.match(/^\.+/)[0].length;
        const rest = mod.slice(dots).replace(/\./g, '/');
        const up = dots > 1 ? '../'.repeat(dots - 1) : './';
        const tgt = resolveRel(f, up + rest);
        if (tgt && tgt !== f) adj.get(f).add(tgt);
      } else {
        const cand = mod.replace(/\./g, '/') + '.py';
        if (fileSet.has(cand) && cand !== f) adj.get(f).add(cand);
      }
    }
  }

  const add = (tgt) => {
    if (tgt && tgt !== f && fileSet.has(tgt)) adj.get(f).add(tgt);
  };
  const dirF = path.posix.dirname(f);
  // Java/Kotlin: import com.x.Y -> arquivo .../com/x/Y.java|kt
  if (/\.(java|kt)$/i.test(f))
    for (const m of txt.matchAll(RE_JAVA)) {
      const p = m[1].split('.'),
        suf = '/' + p.join('/');
      add((porNome.get(p[p.length - 1]) || []).find((x) => ('/' + x.replace(/\.(java|kt)$/i, '')).endsWith(suf)));
    }
  // Go: import "modulo/sub/pkg" -> um arquivo da pasta do pacote (aresta por pacote)
  if (/\.go$/.test(f)) {
    const imps = [];
    for (const m of txt.matchAll(RE_GO)) {
      if (m[2]) imps.push(m[2]);
      else for (const q of m[1].matchAll(/"([^"]+)"/g)) imps.push(q[1]);
    }
    for (const imp of imps)
      for (const g of goMods)
        if (imp === g.mod || imp.startsWith(g.mod + '/')) {
          const d = path.posix.normalize(path.posix.join(g.dir, imp.slice(g.mod.length + 1) || '.'));
          if (d !== dirF) add((goPorPasta.get(d) || []).slice().sort()[0]);
        }
  }
  // Rust: mod x; e use crate::a::b
  if (/\.rs$/.test(f)) {
    const base = /(^|\/)(mod|lib|main)\.rs$/.test(f) ? dirF : path.posix.join(dirF, path.posix.basename(f, '.rs'));
    for (const m of txt.matchAll(RE_RUST_MOD)) add([`${base}/${m[1]}.rs`, `${base}/${m[1]}/mod.rs`].find((c) => fileSet.has(c)));
    const i = f.lastIndexOf('src/'),
      src = i >= 0 ? f.slice(0, i + 3) : null;
    if (src)
      for (const m of txt.matchAll(RE_RUST_USE)) {
        const p = m[1].split('::').filter(Boolean);
        for (let k = p.length; k > 0; k--) {
          const c = [`${src}/${p.slice(0, k).join('/')}.rs`, `${src}/${p.slice(0, k).join('/')}/mod.rs`].find((x) => fileSet.has(x));
          if (c) {
            add(c);
            break;
          }
        }
      }
  }
  // PHP: require/include relativo e use com PSR-4 do composer.json
  if (/\.php$/i.test(f)) {
    for (const m of txt.matchAll(RE_PHP_REQ)) add(path.posix.normalize(path.posix.join(dirF, m[1].replace(/^\//, ''))));
    for (const m of txt.matchAll(RE_PHP_USE)) {
      const cls = m[1].replace(/^\\/, '');
      for (const [ns, d] of psr4) if (cls.startsWith(ns + '\\')) add(path.posix.normalize(`${d}/${cls.slice(ns.length + 1).replace(/\\/g, '/')}.php`));
    }
  }
  // Ruby: require_relative
  if (/\.rb$/i.test(f)) for (const m of txt.matchAll(RE_RB)) add(path.posix.normalize(path.posix.join(dirF, m[1].endsWith('.rb') ? m[1] : m[1] + '.rb')));

  // Simbolos exportados/top-level para deriva de casing
  if (!TEST_FILE.test(f)) {
    for (const m of txt.matchAll(RE_SYM_JS)) {
      const s = m[1];
      if (/^[a-z]+[A-Z]/.test(s)) camelSyms.add(`${s} (${f})`);
      else if (/^[a-z]+_[a-z]/.test(s)) snakeSyms.add(`${s} (${f})`);
    }
    if (/\.py$/i.test(f)) {
      for (const m of txt.matchAll(RE_SYM_PY)) {
        const s = m[1];
        if (s.startsWith('_')) continue;
        if (/^[a-z]+[A-Z]/.test(s)) camelSyms.add(`${s} (${f})`);
        else if (/^[a-z]+_[a-z]/.test(s)) snakeSyms.add(`${s} (${f})`);
      }
    }
  }

  // Duplicacao por janela deslizante de 5 linhas normalizadas (fora testes).
  // Arquivo que comeca com "banca:copia-sincronizada" e copia de proposito (cada pacote roda sozinho)
  // e conferida por teste: fica fora da conta.
  const copiaSincronizada = /^\s*(\/\/|#)\s*banca:copia-sincronizada/.test(ls[0] || '');
  if (!TEST_FILE.test(f) && !copiaSincronizada && ls.length >= 5) {
    const norm = ls.map((l) =>
      l
        .replace(/\/\/.*$|#.*$/, '')
        .replace(/\s+/g, ' ')
        .trim(),
    );
    for (let i = 0; i <= norm.length - 5; i++) {
      const blk = norm.slice(i, i + 5);
      if (blk.some((x) => x.length < 12 || /^(import |from |export |\{|\}|\);?)$/.test(x))) continue;
      const key = blk.join('\n');
      if (!winMap.has(key)) winMap.set(key, []);
      const arr = winMap.get(key);
      if (!arr.some((x) => x.f === f)) arr.push({ f, linha: i + 1 });
    }
  }
}

for (const [f, deps] of adj) for (const d of deps) fanIn.set(d, (fanIn.get(d) || 0) + 1);

// Deteccao de ciclos por DFS
const ciclos = [];
const state = new Map(); // 0=unvisited, 1=visiting, 2=done
const stack = [];
function dfs(u) {
  state.set(u, 1);
  stack.push(u);
  for (const v of adj.get(u) || []) {
    if (state.get(v) === 1) {
      const idx = stack.indexOf(v);
      const cyc = [...stack.slice(idx), v];
      const normKey = [...new Set(cyc)].sort().join('|');
      if (!ciclos.some((c) => c.key === normKey)) ciclos.push({ key: normKey, caminho: cyc });
    } else if (!state.get(v)) dfs(v);
  }
  stack.pop();
  state.set(u, 2);
}
for (const f of files) if (!state.get(f)) dfs(f);

// Duplicados (blocos em 2+ arquivos diferentes)
const duplicados = [...winMap.entries()]
  .filter(([, arr]) => arr.length >= 2)
  .map(([trecho, ocorrencias]) => ({ linhas: 5, ocorrencias, amostra: trecho.split('\n')[0].slice(0, 80) }))
  .slice(0, 20);

// Arquivos orfaos (sem entrada, fora entrypoints e testes)
// script rodado direto (shebang ou pasta bin/scripts/tools/cmd) e ponto de entrada, nao codigo morto
const ehEntrada = (f) => ENTRY.test(f) || /(^|\/)(bin|scripts?|tools?|cmd|cli)\//i.test(f) || /^#!/.test(readText(f).slice(0, 2));
const orfaos = files.filter((f) => !TEST_FILE.test(f) && !ehEntrada(f) && (fanIn.get(f) || 0) === 0 && (adj.get(f)?.size || 0) === 0);

// Git hotspots (ultimos 100 commits: churn + commits com fix/bug/sec)
const hotspots = [];
if (gitInfo('HEAD')) {
  const log = git(['log', '-n', '100', '--pretty=format:__C__%s', '--name-only']);
  if (log.status === 0) {
    const churn = new Map(),
      fixes = new Map();
    let isFix = false;
    for (const l of (log.stdout || '').split(/\r?\n/)) {
      if (l.startsWith('__C__')) {
        isFix = /\b(fix|bug|sec|cve|hotfix|crash|race|leak)\b/i.test(l.slice(5));
        continue;
      }
      const f = l.trim().replace(/\\/g, '/');
      if (!f || !fileSet.has(f) || TEST_FILE.test(f)) continue;
      churn.set(f, (churn.get(f) || 0) + 1);
      if (isFix) fixes.set(f, (fixes.get(f) || 0) + 1);
    }
    for (const [f, ch] of churn) {
      const loc = locMap.get(f) || 0,
        fx = fixes.get(f) || 0;
      const score = Math.round(ch * (1 + fx * 0.5) * Math.log2(Math.max(8, loc)));
      hotspots.push({ arquivo: f, alteracoes: ch, fixes: fx, linhas: loc, fanIn: fanIn.get(f) || 0, score });
    }
    hotspots.sort((a, b) => b.score - a.score);
  }
}

const topFanIn = [...fanIn.entries()]
  .filter(([, n]) => n > 0)
  .sort((a, b) => b[1] - a[1])
  .slice(0, 10)
  .map(([arquivo, dependentes]) => ({ arquivo, dependentes }));
const topFanOut = [...adj.entries()]
  .filter(([, s]) => s.size > 0)
  .sort((a, b) => b[1].size - a[1].size)
  .slice(0, 10)
  .map(([arquivo, s]) => ({ arquivo, imports: s.size }));
const derivaCasing = camelSyms.size && snakeSyms.size ? { camel: [...camelSyms].slice(0, 5), snake: [...snakeSyms].slice(0, 5) } : null;

// linguagens presentes sem resolvedor de import: declaradas, nunca contadas como "sem ciclos"
const semGrafo = {};
for (const f of files)
  if (!COM_GRAFO.test(f)) {
    const e = path.posix.extname(f).slice(1).toLowerCase();
    semGrafo[e] = (semGrafo[e] || 0) + 1;
  }
const grafoNaoCoberto = Object.entries(semGrafo).map(([e, n]) => `.${e} (${n} arquivo(s))`);

const report = {
  data: new Date().toISOString(),
  totalArquivos: files.length,
  ciclos: ciclos.map((c) => c.caminho),
  gigantes,
  grafoNaoCoberto,
  duplicados,
  orfaos: orfaos.slice(0, 20),
  derivaCasing,
  topFanIn,
  topFanOut,
  hotspots: hotspots.slice(0, 10),
};

mkdir(path.dirname(outFile));
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));

// Diagrama Mermaid das principais arestas
const mmdEdges = [];
for (const [u, vs] of adj) {
  for (const v of vs) {
    if (mmdEdges.length < 60) mmdEdges.push(`  "${u}" --> "${v}"`);
  }
}
fs.writeFileSync(mmdFile, `flowchart LR\n${mmdEdges.join('\n') || '  %% sem imports internos detectados'}\n`);

const L = (s) => console.log(s);
L('\nBANCA-SELO AUDITORIA — arquitetura e hotspots\n');
L(`arquivos ......... ${files.length}`);
L(`ciclos ........... ${report.ciclos.length}`);
report.ciclos.slice(0, 5).forEach((c) => L('  ' + c.join(' -> ')));
L(`arquivos >1000L .. ${gigantes.length}`);
L(`duplicacoes ...... ${duplicados.length}`);
L(`orfaos ........... ${orfaos.length}`);
if (grafoNaoCoberto.length) L(`grafo parcial .... imports nao mapeados: ${grafoNaoCoberto.join(', ')}`);
L(`deriva casing .... ${derivaCasing ? 'sim (camelCase + snake_case)' : 'ok'}`);
if (hotspots.length) {
  L('top hotspots:');
  hotspots.slice(0, 5).forEach((h) => L(`  ${h.arquivo}  (${h.alteracoes} commits, ${h.fixes} fixes, ${h.linhas}L, fanIn=${h.fanIn})`));
}
L(`\nrelatorio: ${path.relative(process.cwd(), outFile)}  |  diagrama: ${path.relative(process.cwd(), mmdFile)}\n`);
process.exit(report.ciclos.length ? 1 : 0);
