#!/usr/bin/env node
// Lint sem dependencias dos scripts da skill (identico nas 3 skills; tools/sync-comum.mjs copia).
//   - sintaxe (node --check)
//   - import nao usado
//   - catch vazio sem motivo (aceito: comentario /* banca:ok motivo */ dentro do bloco)
//   - console.log em _lib.mjs (biblioteca nao imprime; quem imprime e o script)
// Uso: node tests/lint.mjs   (codigo 1 se achar problema)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const alvos = ['scripts', 'scripts/comum', 'tests'].flatMap((d) =>
  fs.existsSync(path.join(SKILL, d))
    ? fs
        .readdirSync(path.join(SKILL, d))
        .filter((f) => f.endsWith('.mjs'))
        .map((f) => path.join(SKILL, d, f))
    : [],
);
const MAX_LINHA = 220; // linha maior que isso: quebre em variaveis/funcoes com nome
const problemas = [];

for (const f of alvos) {
  const rel = path.relative(SKILL, f).replace(/\\/g, '/');
  const s = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8', timeout: 30000 });
  if (s.status !== 0) {
    problemas.push(`${rel}: erro de sintaxe\n${s.stderr.trim().split('\n').slice(0, 4).join('\n')}`);
    continue;
  }
  const txt = fs.readFileSync(f, 'utf8');
  // sem strings, regex literais simples e comentarios, para contar uso de identificador
  // comentario de linha so depois de espaco/inicio: "//" dentro de regex (/https?:\/\//) nao e comentario
  const corpo = txt
    .replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of txt.matchAll(/^\s*import\s+(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s+['"][^'"]+['"]/gm)) {
    const nomes = [
      m[1],
      ...(m[2] || '').split(',').map((x) =>
        x
          .trim()
          .split(/\s+as\s+/)
          .pop(),
      ),
    ].filter(Boolean);
    // uso = identificador que nao e propriedade (obj.nome); spread (...nome) conta como uso
    for (const n of nomes)
      if (!new RegExp(`(?<![\\w$])(?<![^.]\\.)${n.replace(/\$/g, '\\$')}(?![\\w$])`).test(corpo)) problemas.push(`${rel}: import nao usado: ${n}`);
  }
  // usa algo exportado pelo _lib.mjs da mesma pasta sem importar (ReferenceError so na hora de rodar)
  const lib = path.join(path.dirname(f), '_lib.mjs');
  if (fs.existsSync(lib) && f !== lib) {
    // exportados do _lib, seguindo `export * from './comum/x.mjs'`
    const exportsDe = (arq, vistos = new Set()) => {
      if (vistos.has(arq) || !fs.existsSync(arq)) return [];
      vistos.add(arq);
      const t = fs.readFileSync(arq, 'utf8');
      return [
        ...[...t.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|class)\s+(\w+)/gm)].map((m) => m[1]),
        ...[...t.matchAll(/^export\s+\*\s+from\s+['"](\.[^'"]+)['"]/gm)].flatMap((m) => exportsDe(path.resolve(path.dirname(arq), m[1]), vistos)),
      ];
    };
    const exportados = exportsDe(lib);
    const importados = new Set(
      [...txt.matchAll(/^\s*import\s*\{([^}]*)\}\s*from\s+['"][^'"]*_lib\.mjs['"]/gm)].flatMap((m) =>
        m[1].split(',').map((x) =>
          x
            .trim()
            .split(/\s+as\s+/)
            .pop(),
        ),
      ),
    );
    // "git (x)" em mensagem nao e chamada; por linha, para aspas dentro de regex nao desalinharem o resto
    const semTexto = corpo
      .split('\n')
      .map((l) => l.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, "''"))
      .join('\n');
    for (const n of exportados) {
      if (importados.has(n) || new RegExp(`(?:const|let|var|function|class)\\s+${n}\\b|[{,]\\s*${n}\\s*[,}=]`).test(semTexto)) continue;
      if (new RegExp(`(?<![\\w$.])${n}\\s*\\(`).test(semTexto)) problemas.push(`${rel}: usa ${n}() do _lib.mjs sem importar`);
    }
  }
  txt.split(/\r?\n/).forEach((l, i) => {
    if (/catch\s*(\([^)]*\))?\s*\{\s*\}/.test(l) && !/banca:ok/.test(l)) problemas.push(`${rel}:${i + 1}: catch vazio sem motivo (use /* banca:ok motivo */)`);
    if (/(_lib|[\\/]comum[\\/]\w+)\.mjs$/.test(f) && /^\s*console\.log\(/.test(l)) problemas.push(`${rel}:${i + 1}: console.log em biblioteca`);
    // regex de detector (sozinha na linha ou numa tabela [nome, /regex/]) e uma unidade so: nao quebra bem
    const soRegex = /^\s*(\[['"][^'"]+['"],\s*)?\/.+\/[gimsuy]*\s*[,;\]]*\s*(\/\/.*)?$/.test(l) || /^\s*(export )?const \w+ = \//.test(l);
    if (l.length > MAX_LINHA && !soRegex && !/banca:ok/.test(l))
      problemas.push(`${rel}:${i + 1}: linha com ${l.length} caracteres (max ${MAX_LINHA})`);
  });
}

if (problemas.length) {
  console.error(problemas.join('\n'));
  console.error(`\nlint: ${problemas.length} problema(s) em ${alvos.length} arquivo(s)`);
  process.exit(1);
}
console.log(`lint: ok (${alvos.length} arquivo(s))`);
