#!/usr/bin/env node
// Mapa de arquitetura universal: grafo de imports, ciclos, fan-in/fan-out,
// hotspots do git (churn x tamanho x fix), duplicacao e deriva de casing.
//
//   node arch.mjs                  # gera out/audit-arch.json e out/audit-arch.mmd
//   node arch.mjs --src src        # escopo em pasta(s) especifica(s)

import fs from 'node:fs';
import path from 'node:path';
import { args, list, mkdir, readText, walk, git, gitInfo } from './_lib.mjs';

const o = args();
const roots = list(o.src, ['.']);
const outFile = path.resolve(o.out && o.out !== true ? o.out : 'out/audit-arch.json');
const mmdFile = outFile.replace(/\.json$/i, '.mmd');

const SRC_EXT = /\.(m?[jt]sx?|cjs|cts|mts|py|go|rs|java|kt|cs|php|rb|swift|astro|vue|svelte)$/i;
const TEST_FILE = /(^|[\\/])(tests?|__tests__|spec|fixtures?|testdata)[\\/]|\.(test|spec)\.[a-z]+$|(^|[\\/])test_[^\\/]+\.py$|_test\.(py|go)$|conftest\.py$/i;
const ENTRY = /(^|[\\/])(index|main|app|server|cli|mod|lib|__init__|manage|program)\.[a-z]+$|(^|[\\/])pages[\\/]|routes?[\\/]/i;

const files = walk(roots).filter((f) => SRC_EXT.test(f)).map((f) => f.replace(/\\/g, '/'));
const fileSet = new Set(files);

// Resolver caminho de import relativo para arquivo conhecido
function resolveRel(from, spec) {
  if (!spec || (!spec.startsWith('.') && !spec.startsWith('/'))) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  const cands = [
    base, `${base}.js`, `${base}.mjs`, `${base}.ts`, `${base}.tsx`, `${base}.jsx`, `${base}.py`, `${base}.astro`, `${base}.vue`,
    `${base}/index.js`, `${base}/index.ts`, `${base}/index.tsx`, `${base}/__init__.py`,
  ];
  return cands.find((c) => fileSet.has(c)) || null;
}

const adj = new Map(files.map((f) => [f, new Set()]));
const fanIn = new Map(files.map((f) => [f, 0]));
const locMap = new Map();
const gigantes = [];
const winMap = new Map(); // hash de janela de 6 linhas -> lista de { f, linha }
const camelSyms = new Set(), snakeSyms = new Set();

const RE_JS = /(?:import\s+(?:[\s\S]*?\s+from\s+)?|export\s+[\s\S]*?\s+from\s+|require\s*\(\s*)['"]([^'"]+)['"]/g;
const RE_PY = /^\s*(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/gm;
const RE_SYM_JS = /\bexport\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_]\w*)/g;
const RE_SYM_PY = /^def\s+([A-Za-z_]\w*)\s*\(/gm;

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

  // Duplicacao por janela deslizante de 5 linhas normalizadas (fora testes)
  if (!TEST_FILE.test(f) && ls.length >= 5) {
    const norm = ls.map((l) => l.replace(/\/\/.*$|#.*$/, '').replace(/\s+/g, ' ').trim());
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
  state.set(u, 1); stack.push(u);
  for (const v of adj.get(u) || []) {
    if (state.get(v) === 1) {
      const idx = stack.indexOf(v);
      const cyc = [...stack.slice(idx), v];
      const normKey = [...new Set(cyc)].sort().join('|');
      if (!ciclos.some((c) => c.key === normKey)) ciclos.push({ key: normKey, caminho: cyc });
    } else if (!state.get(v)) dfs(v);
  }
  stack.pop(); state.set(u, 2);
}
for (const f of files) if (!state.get(f)) dfs(f);

// Duplicados (blocos em 2+ arquivos diferentes)
const duplicados = [...winMap.entries()]
  .filter(([, arr]) => arr.length >= 2)
  .map(([trecho, ocorrencias]) => ({ linhas: 5, ocorrencias, amostra: trecho.split('\n')[0].slice(0, 80) }))
  .slice(0, 20);

// Arquivos orfaos (sem entrada, fora entrypoints e testes)
const orfaos = files.filter((f) => !TEST_FILE.test(f) && !ENTRY.test(f) && (fanIn.get(f) || 0) === 0 && (adj.get(f)?.size || 0) === 0);

// Git hotspots (ultimos 100 commits: churn + commits com fix/bug/sec)
const hotspots = [];
if (gitInfo('HEAD')) {
  const log = git(['log', '-n', '100', '--pretty=format:__C__%s', '--name-only']);
  if (log.status === 0) {
    const churn = new Map(), fixes = new Map();
    let isFix = false;
    for (const l of (log.stdout || '').split(/\r?\n/)) {
      if (l.startsWith('__C__')) { isFix = /\b(fix|bug|sec|cve|hotfix|crash|race|leak)\b/i.test(l.slice(5)); continue; }
      const f = l.trim().replace(/\\/g, '/');
      if (!f || !fileSet.has(f) || TEST_FILE.test(f)) continue;
      churn.set(f, (churn.get(f) || 0) + 1);
      if (isFix) fixes.set(f, (fixes.get(f) || 0) + 1);
    }
    for (const [f, ch] of churn) {
      const loc = locMap.get(f) || 0, fx = fixes.get(f) || 0;
      const score = Math.round(ch * (1 + fx * 0.5) * Math.log2(Math.max(8, loc)));
      hotspots.push({ arquivo: f, alteracoes: ch, fixes: fx, linhas: loc, fanIn: fanIn.get(f) || 0, score });
    }
    hotspots.sort((a, b) => b.score - a.score);
  }
}

const topFanIn = [...fanIn.entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([arquivo, dependentes]) => ({ arquivo, dependentes }));
const topFanOut = [...adj.entries()].filter(([, s]) => s.size > 0).sort((a, b) => b[1].size - a[1].size).slice(0, 10).map(([arquivo, s]) => ({ arquivo, imports: s.size }));
const derivaCasing = camelSyms.size && snakeSyms.size ? { camel: [...camelSyms].slice(0, 5), snake: [...snakeSyms].slice(0, 5) } : null;

const report = {
  data: new Date().toISOString(),
  totalArquivos: files.length,
  ciclos: ciclos.map((c) => c.caminho),
  gigantes,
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
L(`deriva casing .... ${derivaCasing ? 'sim (camelCase + snake_case)' : 'ok'}`);
if (hotspots.length) { L('top hotspots:'); hotspots.slice(0, 5).forEach((h) => L(`  ${h.arquivo}  (${h.alteracoes} commits, ${h.fixes} fixes, ${h.linhas}L, fanIn=${h.fanIn})`)); }
L(`\nrelatorio: ${path.relative(process.cwd(), outFile)}  |  diagrama: ${path.relative(process.cwd(), mmdFile)}\n`);
process.exit(report.ciclos.length ? 1 : 0);
