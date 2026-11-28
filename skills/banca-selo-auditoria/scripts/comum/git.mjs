// banca:copia-sincronizada — git: diff, ignorados e .gitignore sem git.
// Origem: banca-selo-auditoria/scripts/comum/git.mjs. Edite la e rode `node tools/sync-comum.mjs`
// (tests/comum.test.mjs confere que a copia da banca-selo-backend esta igual).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// ---------- git ----------
// core.quotePath=false: nomes com acento vinham entre aspas com \303 e sumiam.
// core.fsmonitor=false: o .git/config de um repositorio de terceiros pode apontar um programa que o
// `git status` executaria (vetor de RCE ao auditar repositorio nao confiavel).
const G = ['-c', 'core.quotePath=false', '-c', 'core.fsmonitor=false'];
const GIT_TIMEOUT = 60000;
export const git = (a, { cwd = process.cwd(), input } = {}) =>
  spawnSync('git', [...G, ...a], { cwd, input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: GIT_TIMEOUT });

export function gitInfo(base = 'HEAD') {
  if (git(['rev-parse', '--is-inside-work-tree']).status !== 0) return null;
  const root = git(['rev-parse', '--show-toplevel']).stdout.trim();
  const temCommit = git(['rev-parse', '--verify', '-q', 'HEAD']).status === 0;
  if (!temCommit) return { root, semCommit: true };
  if (git(['rev-parse', '--verify', '-q', base + '^{commit}']).status !== 0) return { root, erro: `"${base}" nao existe neste repo` };
  // base que nao e HEAD (ex.: main): compara com o merge-base, como "git diff main...HEAD",
  // para nao contar o que entrou na main depois que o ramo saiu dela.
  let ref = base;
  if (base !== 'HEAD') {
    const mb = git(['merge-base', base, 'HEAD']);
    if (mb.status === 0) ref = mb.stdout.trim();
  }
  return { root, ref };
}

// Caminho real dos dois lados: no Windows o cwd pode vir em formato 8.3 (C:\Users\RUNNER~1) e o git
// devolve o nome longo; sem isso o path.relative vira "../.." e todo arquivo do diff era descartado.
const real = (p) => {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return path.resolve(p); // banca:ok caminho que nao existe mais: usa como veio
  }
};
const rel = (root, f) => path.relative(real(process.cwd()), path.join(real(root), f));
const dentro = (f) => !f.startsWith('..') && fs.existsSync(f);

// Arquivos alterados (contra ref) + nao rastreados, e as linhas adicionadas de cada um.
// linhas: Map<arquivo, Set<linha>>; arquivo em `novos` = todas as linhas contam.
export function changes(info) {
  const { root } = info;
  const untracked = git(['ls-files', '--others', '--exclude-standard'])
    .stdout.split(/\r?\n/)
    .filter(Boolean)
    .map((f) => rel(root, f));
  if (info.semCommit) {
    const todos = [
      ...new Set([
        ...git(['ls-files'])
          .stdout.split(/\r?\n/)
          .filter(Boolean)
          .map((f) => rel(root, f)),
        ...untracked,
      ]),
    ];
    return { arquivos: todos.filter(dentro), linhas: new Map(), novos: new Set(todos) };
  }
  const nomes = git(['diff', '--name-only', '--diff-filter=ACMR', info.ref])
    .stdout.split(/\r?\n/)
    .filter(Boolean)
    .map((f) => rel(root, f));
  // -w: linha que so mudou de indentacao (ex.: entrou num bloco with/try) nao conta como nova
  const d = git(['diff', '-U0', '-w', '--no-color', '--no-ext-diff', '--no-textconv', info.ref]).stdout;
  const linhas = new Map();
  let cur = null;
  for (const l of d.split(/\r?\n/)) {
    const f = l.match(/^\+\+\+ b\/(.+)$/);
    if (f) {
      cur = rel(root, f[1]);
      linhas.set(cur, new Set());
      continue;
    }
    if (l.startsWith('+++ ')) {
      cur = null;
      continue;
    }
    const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (h && cur) {
      const s = Number(h[1]),
        n = h[2] === undefined ? 1 : Number(h[2]);
      for (let i = 0; i < n; i++) linhas.get(cur).add(s + i);
    }
  }
  // rastreado, alterado so em espaco em branco -> nao aparece no diff -w -> conjunto vazio
  for (const f of nomes) if (!linhas.has(f)) linhas.set(f, new Set());
  return { arquivos: [...new Set([...nomes, ...untracked])].filter(dentro), linhas, novos: new Set(untracked) };
}

// Arquivos ignorados pelo git, numa chamada so.
export function ignored(files) {
  if (!files.length) return new Set();
  // git so entende "/": com "\" do Windows, arquivo ignorado em subpasta parecia exposto
  const r = git(['check-ignore', '--stdin'], { input: files.map((f) => f.replace(/\\/g, '/')).join('\n') });
  return new Set(
    (r.stdout || '')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((f) => path.normalize(f)),
  );
}

// Sem git: o .gitignore cobre o arquivo? Suporta *, **, ?, / no inicio (ancorado), / no fim (pasta) e !negacao.
export function gitignoreMatch(f, giText) {
  const alvo = String(f).replace(/\\/g, '/').replace(/^\.\//, '');
  let hit = false;
  for (const raw of String(giText || '').split(/\r?\n/)) {
    let p = raw.trim();
    if (!p || p.startsWith('#')) continue;
    const neg = p.startsWith('!');
    if (neg) p = p.slice(1);
    const pasta = p.endsWith('/');
    if (pasta) p = p.slice(0, -1);
    const ancorado = p.includes('/');
    p = p.replace(/^\//, '');
    const corpo = p
      .split('**')
      .map((s) =>
        s
          .replace(/[.+^${}()|[\]\\]/g, '\\$&')
          .replace(/\*/g, '[^/]*')
          .replace(/\?/g, '[^/]'),
      )
      .join('.*');
    const re = new RegExp(`^${corpo}${pasta ? '/.+' : '(/.+)?'}$`);
    const partes = alvo.split('/');
    const cands = ancorado ? [alvo] : partes.map((_, i) => partes.slice(i).join('/'));
    if (cands.some((x) => re.test(x))) hit = !neg;
  }
  return hit;
}
