#!/usr/bin/env node
// Mantem igual o que e compartilhado entre as skills (a origem e sempre a banca-selo-auditoria):
//   - scripts/comum/*.mjs .................... auditoria -> backend
//   - tests/lint.mjs, tests/_helpers.mjs ..... auditoria -> backend e design
//   - tests/comum.test.mjs, tests/arquitetura.test.mjs .. auditoria -> backend (arquitetura tambem -> design)
//
//   node tools/sync-comum.mjs          # copia
//   node tools/sync-comum.mjs --check  # so confere (codigo 1 se algo divergir) - roda no CI
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const S = (skill, f) => path.join(ROOT, 'skills', skill === 'banca-selo' ? 'banca-selo' : `banca-selo-${skill}`, f);
const ler = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const check = process.argv.includes('--check');
const divergiu = [];

const comuns = fs
  .readdirSync(S('auditoria', 'scripts/comum'))
  .filter((f) => f.endsWith('.mjs'))
  .map((f) => [`scripts/comum/${f}`, ['backend', 'banca-selo']]);
const pares = [
  ...comuns,
  ['tests/lint.mjs', ['backend', 'design', 'banca-selo']],
  ['tests/_helpers.mjs', ['backend', 'design', 'banca-selo']],
  ['tests/comum.test.mjs', ['backend']],
  ['tests/arquitetura.test.mjs', ['backend', 'design']],
];
for (const [f, destinos] of pares) {
  if (!fs.existsSync(S('auditoria', f))) continue;
  const a = ler(S('auditoria', f));
  for (const d of destinos) {
    const dest = S(d, f);
    if (fs.existsSync(dest) && ler(dest) === a) continue;
    if (check) divergiu.push(`${d}/${f}`);
    else {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, a);
    }
  }
}
// arquivo em backend/scripts/comum que nao existe mais na origem
for (const f of fs.existsSync(S('backend', 'scripts/comum')) ? fs.readdirSync(S('backend', 'scripts/comum')) : []) {
  if (!fs.existsSync(S('auditoria', `scripts/comum/${f}`))) divergiu.push(`backend/scripts/comum/${f} (sobra: nao existe na auditoria)`);
}

if (divergiu.length) {
  console.error(`divergiu da banca-selo-auditoria: ${divergiu.join(', ')}${check ? '\nRode: node tools/sync-comum.mjs' : ''}`);
  if (check || divergiu.some((x) => /sobra/.test(x))) process.exit(1);
}
console.log(check ? 'compartilhado igual nas 3 skills.' : 'sincronizado a partir da banca-selo-auditoria.');
