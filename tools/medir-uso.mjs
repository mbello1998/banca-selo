#!/usr/bin/env node
// Mede tempo ativo e tokens de cada marco do projeto a partir dos transcripts locais do Claude Code
// (~/.claude/projects/**/*.jsonl) e do Antigravity (~/.gemini/antigravity/brain/<id>/.system_generated/logs/transcript.jsonl).
// So numeros e horarios saem daqui: nenhum texto de conversa e lido para o resultado.
//
//   node tools/medir-uso.mjs --sessoes 518be28a,83055ea9,889c4f83 --antigravity 8444b0b6,c7a335be --antigravity-sub 3734040c,98d6ddfd
//
// Marcos (janelas de horario de Brasilia) vem de docs/marcos.json. Tempo ativo = soma dos intervalos
// entre eventos das sessoes principais menores que 15 min (pausa longa nao conta). Subagentes somam tokens.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : null;
};
const splitIds = (k) => (arg(k) || '').split(',').filter(Boolean);
const ids = splitIds('sessoes');
const agIds = splitIds('antigravity');
const agSubIds = splitIds('antigravity-sub');
if (!ids.length && !agIds.length) {
  console.error('Informe --sessoes <id1,id2,...> e/ou --antigravity <id1,id2,...>');
  process.exit(2);
}

const BASE = arg('transcripts') || path.join(os.homedir(), '.claude', 'projects');
const AG_BASE = arg('antigravity-dir') || path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
const marcos = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/marcos.json'), 'utf8'));

const arquivos = [];
const walk = (d) => {
  if (!fs.existsSync(d)) return;
  for (const n of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, n.name);
    if (n.isDirectory()) walk(p);
    else if (n.name.endsWith('.jsonl') && ids.some((id) => p.includes(id))) arquivos.push(p);
  }
};
if (ids.length) walk(BASE);

const eventos = [],
  respostas = [];

for (const f of arquivos) {
  const vistos = new Set();
  const sub = /subagents?[\\/]/.test(f);
  for (const l of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!l) continue;
    let j;
    try {
      j = JSON.parse(l);
    } catch {
      continue; // banca:ok linha truncada do transcript
    }
    const t = Date.parse(j.timestamp);
    if (Number.isNaN(t)) continue;
    eventos.push({ t, sub });
    const u = j.message && j.message.usage,
      id = j.message && j.message.id;
    if (!u || j.type !== 'assistant' || (id && vistos.has(id))) continue;
    if (id) vistos.add(id);
    const cache = (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
    respostas.push({ t, sub, saida: u.output_tokens || 0, total: (u.output_tokens || 0) + (u.input_tokens || 0) + cache });
  }
}

const lerAntigravity = (listaIds, sub) => {
  if (!listaIds.length || !fs.existsSync(AG_BASE)) return;
  for (const d of fs.readdirSync(AG_BASE, { withFileTypes: true })) {
    if (!d.isDirectory() || !listaIds.some((id) => d.name.startsWith(id))) continue;
    const f = path.join(AG_BASE, d.name, '.system_generated', 'logs', 'transcript.jsonl');
    if (!fs.existsSync(f)) continue;
    for (const l of fs.readFileSync(f, 'utf8').split('\n')) {
      if (!l) continue;
      let j;
      try {
        j = JSON.parse(l);
      } catch {
        continue; // banca:ok linha truncada do transcript
      }
      const t = Date.parse(j.created_at);
      if (Number.isNaN(t)) continue;
      eventos.push({ t, sub });
      if (j.output_tokens || j.input_tokens || j.cache_read_tokens) {
        const saida = j.output_tokens || 0;
        const total = saida + (j.input_tokens || 0) + (j.cache_read_tokens || 0);
        respostas.push({ t, sub, saida, total });
      }
    }
  }
};
lerAntigravity(agIds, false);
lerAntigravity(agSubIds, true);

const quando = (s) => Date.parse(s.replace(' ', 'T') + ':00-03:00');
const ativoEntre = (a, b) => {
  const ts = eventos
    .filter((e) => !e.sub && e.t >= a && e.t < b)
    .map((e) => e.t)
    .sort((x, y) => x - y);
  let ms = 0;
  for (let i = 1; i < ts.length; i++) if (ts[i] - ts[i - 1] < 15 * 60e3) ms += ts[i] - ts[i - 1];
  return Math.round(ms / 60e3);
};
const linha = marcos.map((m) => {
  const a = quando(m.de),
    b = quando(m.ate);
  const rs = respostas.filter((r) => r.t >= a && r.t < b);
  return {
    ...m,
    ativoMin: ativoEntre(a, b),
    respostas: rs.length,
    subagentes: rs.filter((r) => r.sub).length,
    tokensSaida: rs.reduce((s, r) => s + r.saida, 0),
    tokensTotal: rs.reduce((s, r) => s + r.total, 0),
    medido: rs.length > 0,
  };
});
const soma = (k) => linha.reduce((s, m) => s + m[k], 0);
const brt = (t) => new Date(t - 3 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
const fim = Math.max(...eventos.filter((e) => !e.sub).map((e) => e.t));
const total = {
  inicio: marcos[0].de,
  ultimo: brt(fim),
  ativoMin: soma('ativoMin'),
  respostas: soma('respostas'),
  tokensSaida: soma('tokensSaida'),
  tokensTotal: soma('tokensTotal'),
  sessoes: ids.length + agIds.length,
  claudeSessoes: ids.length,
  antigravitySessoes: agIds.length,
  naoMedidos: linha.filter((m) => !m.medido).map((m) => m.titulo),
};
const saida = path.join(ROOT, 'docs/linha-do-tempo.json');
fs.writeFileSync(
  saida,
  JSON.stringify({ geradoEm: brt(Date.now()), fonte: 'transcripts do Claude Code e do Antigravity (usage de cada resposta)', total, marcos: linha }, null, 2) + '\n',
);
console.log(`${path.relative(ROOT, saida)}: ${linha.length} marcos, ${total.ativoMin} min ativos, ${total.tokensSaida} tokens de saida, ${total.tokensTotal} processados`);
