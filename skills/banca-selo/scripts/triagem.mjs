#!/usr/bin/env node
// Triagem rapida da banca-selo: detecta perfil do projeto (frontend/backend/fullstack/geral),
// faz olhar por cima no pilar escolhido e gera grade conservadora de pontuacao.
//
//   node triagem.mjs                  # resumo do projeto
//   node triagem.mjs --pilar backend  # olhar rapido + grade conservadora + salva em out/triagem.json
import fs from 'node:fs';
import path from 'node:path';
import { args, mkdir, analisarProjeto, gerarGrade, salvarHistorico } from './_lib.mjs';

const o = args();
const analise = analisarProjeto('.');
const pilar = o.pilar && o.pilar !== true ? String(o.pilar) : null;
let relatorio = analise;
if (pilar) {
  try {
    relatorio = { ...analise, ...gerarGrade(pilar, analise) };
  } catch (e) {
    console.error(`triagem.mjs: ${e.message}`);
    process.exit(2);
  }
}

if (o.out && o.out !== true) {
  mkdir(path.dirname(o.out));
  fs.writeFileSync(o.out, JSON.stringify(relatorio, null, 2));
}
if (o.historico && pilar) salvarHistorico({ entrada: relatorio });

if (o.json) {
  console.log(JSON.stringify(relatorio, null, 2));
} else {
  console.log(`BANCA-SELO TRIAGEM — perfil: ${analise.perfil}`);
  console.log(`  sinais: UI=${analise.sinais.uiArquivos} arq | Backend=${analise.sinais.backArquivos} arq | testes=${analise.sinais.temTestes ? 'sim' : 'nao'} | lockfile=${analise.sinais.temLock ? 'sim' : 'nao'}`);
  console.log(`  sugestao de ordem: ${analise.sugestao.join(' -> ')}`);
  if (pilar) {
    console.log(`\nOlhar rapido (${pilar}) — pontos ruins (${relatorio.pontosRuins.length}):`);
    for (const p of relatorio.pontosRuins) console.log(`  - ${p}`);
    console.log('\nGrade conservadora (estimativa inicial, nao nota medida):');
    for (const g of relatorio.grade) console.log(`  ${g.criterio.padEnd(22)} ${String(g.estimativa).padEnd(10)} -> alvo ${g.alvo} (${g.motivo})`);
  }
}
