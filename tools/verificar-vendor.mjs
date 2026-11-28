#!/usr/bin/env node
// Confere se o node_modules vendorizado da banca-selo-design e copia fiel dos pacotes do npm.
// Para cada pacote do package-lock.json: baixa o tarball (npm pack confere o sha512 do lockfile),
// extrai e compara arquivo a arquivo. Arquivo vendorizado que nao existe no tarball ou com conteudo
// diferente = falha. Arquivo do tarball que nao foi vendorizado = ok (a pasta e enxuta de proposito).
//
//   node tools/verificar-vendor.mjs        # precisa de rede (registry.npmjs.org)
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(ROOT, 'skills/banca-selo-design');
const lock = JSON.parse(fs.readFileSync(path.join(SKILL, 'package-lock.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(SKILL, 'package.json'), 'utf8'));
const WIN = process.platform === 'win32';
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const arquivos = (d, base = d) =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .flatMap((n) => (n.isDirectory() ? arquivos(path.join(d, n.name), base) : [path.relative(base, path.join(d, n.name))]));

let falhas = 0;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'banca-vendor-'));
try {
  for (const [k, meta] of Object.entries(lock.packages)) {
    if (!k) continue;
    const nome = k.replace(/^node_modules\//, '');
    if (pkg.dependencies[nome] !== meta.version) {
      console.error(`x ${nome}: package.json pede ${pkg.dependencies[nome]}, lockfile tem ${meta.version}`);
      falhas++;
    }
    const vend = path.join(SKILL, 'node_modules', nome);
    const vjson = JSON.parse(fs.readFileSync(path.join(vend, 'package.json'), 'utf8'));
    if (vjson.version !== meta.version) {
      console.error(`x ${nome}: vendorizado ${vjson.version}, lockfile ${meta.version}`);
      falhas++;
      continue;
    }
    const dest = path.join(tmp, nome.replace('/', '__'));
    fs.mkdirSync(dest, { recursive: true });
    const argv = ['pack', `${nome}@${meta.version}`, '--pack-destination', dest, '--json', '--silent'];
    const p = WIN
      ? spawnSync(['npm', ...argv].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' '), { encoding: 'utf8', shell: true, timeout: 180000 })
      : spawnSync('npm', argv, { encoding: 'utf8', timeout: 180000 });
    if (p.status !== 0) {
      console.error(`x ${nome}: npm pack falhou (sem rede?)\n${p.stderr}`);
      falhas++;
      continue;
    }
    const info = JSON.parse(p.stdout)[0];
    if (info.integrity !== meta.integrity) {
      console.error(`x ${nome}: integrity do tarball difere do lockfile`);
      falhas++;
      continue;
    }
    // caminho relativo + cwd: o tar do Git Bash le 'C:' como host remoto
    const t = spawnSync('tar', ['-xzf', info.filename], { cwd: dest, timeout: 120000 });
    if (t.status !== 0) {
      console.error(`x ${nome}: tar falhou`);
      falhas++;
      continue;
    }
    const ref = path.join(dest, 'package');
    let difs = 0,
      extras = 0;
    for (const f of arquivos(vend)) {
      const r = path.join(ref, f);
      if (!fs.existsSync(r)) {
        extras++;
        if (extras <= 3) console.error(`x ${nome}/${f}: nao existe no tarball oficial`);
        continue;
      }
      if (sha(r) !== sha(path.join(vend, f))) {
        difs++;
        if (difs <= 3) console.error(`x ${nome}/${f}: conteudo diferente do tarball oficial`);
      }
    }
    const total = arquivos(vend).length;
    if (difs || extras) falhas++;
    console.log(`${difs || extras ? 'x' : 'ok'} ${nome}@${meta.version}: ${total} arquivo(s) vendorizado(s), ${difs} diferente(s), ${extras} fora do tarball`);
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(falhas ? 1 : 0);
