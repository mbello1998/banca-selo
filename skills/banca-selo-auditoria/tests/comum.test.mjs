// scripts/comum/*.mjs tem que ser identico em banca-selo-backend e banca-selo-auditoria
// (este arquivo tambem e identico nas 2 skills). Pula se a skill irma nao estiver ao lado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SKILL } from './_helpers.mjs';

const irma = path.join(path.dirname(SKILL), path.basename(SKILL) === 'banca-selo-backend' ? 'banca-selo-auditoria' : 'banca-selo-backend');
const dir = (d) => path.join(d, 'scripts/comum');
const ler = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');

test('scripts/comum identico nas duas skills', { skip: !fs.existsSync(dir(irma)) && 'skill irma ausente' }, () => {
  const a = fs.readdirSync(dir(SKILL)).sort(),
    b = fs.readdirSync(dir(irma)).sort();
  assert.deepEqual(a, b, 'mesmos arquivos');
  for (const f of a) assert.equal(ler(path.join(dir(SKILL), f)), ler(path.join(dir(irma), f)), `${f} divergiu: rode node tools/sync-comum.mjs`);
});

test('todo modulo de comum/ se declara copia sincronizada', () => {
  for (const f of fs.readdirSync(dir(SKILL))) assert.match(ler(path.join(dir(SKILL), f)), /^\/\/ banca:copia-sincronizada/, f);
});
