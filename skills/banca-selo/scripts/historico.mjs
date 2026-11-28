#!/usr/bin/env node
// Salva snapshot, backup seguro (sem .env/node_modules) e atualiza out/historico/GUIA.md.
//
//   node historico.mjs --in out/triagem.json
//   node historico.mjs --in out/audit.json --arquivos src/a.js,src/b.js
import { args, list, readJson, salvarHistorico } from './_lib.mjs';

const o = args();
const arq = o.arquivos && o.arquivos !== true ? list(o.arquivos, []) : [];
const inFile = o.in && o.in !== true ? String(o.in) : null;
const entrada = inFile ? readJson(inFile) : null;
if (!entrada) {
  console.error('Uso: node historico.mjs --in <arquivo.json> [--out out/historico] [--arquivos a,b]');
  process.exit(2);
}
const outDir = o.out && o.out !== true ? String(o.out) : 'out/historico';
const res = salvarHistorico({ entrada, arquivos: arq, outDir });
console.log(`historico salvo: ${res.id} (saiu: ${res.saiu.length}, entrou: ${res.entrou.length}, backup: ${res.copiados.length} arq) -> ${res.guia}`);
