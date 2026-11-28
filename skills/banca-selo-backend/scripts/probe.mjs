#!/usr/bin/env node
// Antes/depois das rotas da API: status, formato da resposta (chaves e tipos, nunca valores) e latencia.
//
//   node probe.mjs --url http://localhost:3000 --routes "GET /health,GET /users/1" --label before
//   # ... fazer as mudancas ...
//   node probe.mjs --url http://localhost:3000 --routes "GET /health,GET /users/1" --label after
//   node probe.mjs --compare out/probe/before.json out/probe/after.json
//
// Rotas: --routes "METODO /caminho,..." (metodo opcional, padrao GET) ou --routes-file rotas.json
//        com [{ "method": "POST", "path": "/x", "body": {...}, "headers": {...} }].
// Opcoes: --n <requisicoes por rota> (padrao 20, +2 de aquecimento), --header "Nome: valor",
//         --timeout <ms> (padrao 10000), --label (padrao run), --out <pasta> (padrao out/probe),
//         (--header e repetivel: --header "Authorization: Bearer x" --header "Cookie: a=1; b=2")
//         --allow-write (libera POST/PUT/PATCH/DELETE), --allow-remote (libera URL que nao e localhost)
//
// Seguranca: so GET/HEAD/OPTIONS por padrao; so localhost por padrao. Cabecalhos nao vao para o JSON.
// --compare sai com codigo 1 se houver mudanca que quebra contrato. Latencia aqui e so informacao
// (poucas amostras, sem medir ruido): regressao de desempenho quem acusa e o bench.mjs --compare.

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { args, mkdir, readJson, routesFrom, pct, httpReq } from './_lib.mjs';

const o = args();
const L = (s) => console.log(s);

// ---------- formato da resposta ----------
// objeto -> { chave: formato }, array -> [formato do 1o item], primitivo -> nome do tipo
const shape = (v, d = 0) => {
  if (d > 6) return '...';
  if (v === null) return 'null';
  if (Array.isArray(v)) return v.length ? [shape(v[0], d + 1)] : ['vazio'];
  if (typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, shape(v[k], d + 1)]));
  return typeof v;
};
// achata em caminhos: { "user.id": "number", "items[]": "array", "items[].name": "string" }
const flat = (s, p = '$', acc = {}) => {
  if (Array.isArray(s)) { acc[p] = 'array'; if (s[0] !== 'vazio') flat(s[0], p + '[]', acc); else acc[p + '[]'] = 'vazio'; }
  else if (s && typeof s === 'object') { acc[p] = 'object'; for (const k of Object.keys(s)) flat(s[k], `${p}.${k}`, acc); }
  else acc[p] = s;
  return acc;
};

// ---------- comparar ----------
if (o.compare) {
  const [fa, fb] = [o.compare, o._[0]].map(String);
  const A = readJson(fa), B = readJson(fb);
  if (!A || !B) { console.error('Uso: --compare out/probe/before.json out/probe/after.json'); process.exit(2); }
  const rotas = [...new Set([...Object.keys(A.rotas), ...Object.keys(B.rotas)])];
  const res = [];
  for (const r of rotas) {
    const a = A.rotas[r], b = B.rotas[r];
    const item = { rota: r, quebra: [], aviso: [], info: [] };
    if (!a) { item.info.push('rota nova'); res.push(item); continue; }
    if (!b) { item.quebra.push('rota nao medida no depois'); res.push(item); continue; }
    if (a.status == null && b.status != null) item.info.push(`rota voltou a responder: ${a.erro || 'erro'} -> ${b.status}`);
    else if (a.status >= 500 && b.status != null && b.status < 500) item.info.push(`erro corrigido: status ${a.status} -> ${b.status}`);
    else if (a.status !== b.status) (b.status >= 500 || b.erro ? item.quebra : (Math.floor(a.status / 100) !== Math.floor(b.status / 100) ? item.quebra : item.aviso)).push(`status ${a.status} -> ${b.status ?? b.erro}`);
    if (a.status != null && a.contentType !== b.contentType) item.aviso.push(`content-type ${a.contentType} -> ${b.contentType}`);
    if (a.formato && b.formato) {
      const fa2 = flat(a.formato), fb2 = flat(b.formato);
      // array vazio num dos lados: o formato do item nao da pra comparar
      const sobVazio = (f, k) => Object.keys(f).some((x) => f[x] === 'vazio' && k.startsWith(x));
      for (const k of Object.keys(fa2)) {
        if (fa2[k] === 'vazio' || fb2[k] === 'vazio') continue;
        if (!(k in fb2) && sobVazio(fb2, k)) { if (!item.aviso.some((x) => x.startsWith('array vazio'))) item.aviso.push(`array vazio no depois: formato do item nao verificado (${Object.keys(fb2).filter((x) => fb2[x] === 'vazio').join(', ')})`); continue; }
        if (!(k in fb2)) item.quebra.push(`campo removido: ${k}`);
        else if (fa2[k] !== fb2[k] && !(fa2[k] === 'null' || fb2[k] === 'null')) item.quebra.push(`tipo mudou: ${k} ${fa2[k]} -> ${fb2[k]}`);
        else if (fa2[k] !== fb2[k]) item.aviso.push(`nulabilidade mudou: ${k} ${fa2[k]} -> ${fb2[k]}`);
      }
      for (const k of Object.keys(fb2)) if (!(k in fa2) && fb2[k] !== 'vazio' && !sobVazio(fa2, k)) item.info.push(`campo novo: ${k}`);
    } else if (a.formato && !b.formato) item.quebra.push('resposta deixou de ser JSON');
    if (a.p95 != null && b.p95 != null) {
      const d = b.p95 - a.p95, p = a.p95 ? (d / a.p95) * 100 : 0;
      const txt = `p95 ${a.p95} -> ${b.p95} ms (${p >= 0 ? '+' : ''}${Math.round(p)}%)`;
      item.info.push(txt);
    }
    if ((b.falhas || 0) > (a.falhas || 0)) item.quebra.push(`requisicoes com erro: ${a.falhas || 0} -> ${b.falhas}`);
    res.push(item);
  }
  const out = path.join(path.dirname(path.resolve(fb)), 'compare.json');
  const quebras = res.reduce((n, r) => n + r.quebra.length, 0);
  // defeitos de contrato no "depois", mesmo sem mudanca (revisao de API publica: consistencia
  // vale mais que o estilo escolhido; 200 com erro no corpo engana o cliente)
  const defeitos = [];
  const camel = new Map(), snake = new Map();
  for (const [rota, b] of Object.entries(B.rotas)) {
    if (!b.formato || typeof b.formato !== 'object' || Array.isArray(b.formato)) { if (!b.formato) continue; }
    const chaves = Object.keys(flat(b.formato)).map((k) => k.split('.').pop().replace('[]', '')).filter((k) => k && k !== '$');
    for (const k of chaves) { if (/^[a-z]+[A-Z]/.test(k)) camel.set(k, rota); else if (/^[a-z]+_[a-z]/.test(k)) snake.set(k, rota); }
    if (b.status >= 200 && b.status < 300 && b.formato && !Array.isArray(b.formato) && typeof b.formato === 'object' && ('error' in b.formato || 'erro' in b.formato)) {
      defeitos.push({ rota, tipo: 'erro-com-status-200', detalhe: `status ${b.status} com chave "${'error' in b.formato ? 'error' : 'erro'}" no corpo` });
    }
  }
  if (camel.size && snake.size) {
    const ex = (m) => [...m].slice(0, 2).map(([k, r]) => `${k} (${r})`).join(', ');
    defeitos.push({ rota: '(api)', tipo: 'casing-misto', detalhe: `camelCase ${ex(camel)} e snake_case ${ex(snake)}: escolha um e use em toda a API` });
  }
  fs.writeFileSync(out, JSON.stringify({ antes: fa, depois: fb, quebras, defeitos, rotas: res }, null, 2));
  L('\nBANCA-SELO BACKEND — antes x depois\n');
  for (const r of res) {
    L(r.rota);
    r.quebra.forEach((x) => L(`  QUEBRA  ${x}`));
    r.aviso.forEach((x) => L(`  aviso   ${x}`));
    r.info.forEach((x) => L(`  info    ${x}`));
    if (!r.quebra.length && !r.aviso.length && !r.info.length) L('  igual');
  }
  if (defeitos.length) { L('\ndefeitos de contrato (no depois):'); defeitos.forEach((d) => L(`  ${d.tipo}  ${d.rota}  ${d.detalhe}`)); }
  L(`\n${quebras} quebra(s) de contrato (latencia: use bench.mjs --compare)`);
  L(`relatorio: ${path.relative(process.cwd(), out)}\n`);
  process.exit(quebras ? 1 : 0);
}

// ---------- medir ----------
const N = Number(o.n) || 20, T = Number(o.timeout) || 10000;
const { base, rotas, headers } = routesFrom(o, N);
const label = o.label && o.label !== true ? String(o.label) : 'run';
const outDir = path.resolve(o.out && o.out !== true ? o.out : 'out/probe');

const resultado = { data: new Date().toISOString(), url: base, n: N, rotas: {} };
const agent = new (new URL(base).protocol === 'https:' ? https : http).Agent({ keepAlive: true, maxSockets: 1 });
L(`\nBANCA-SELO BACKEND — medindo ${rotas.length} rota(s) em ${base} (${N}x cada)\n`);
for (const r of rotas) {
  const method = r.method, key = `${method} ${r.path}`;
  const tempos = []; let status = null, ct = null, formato = null, falhas = 0, erro = null, bytes = null;
  for (let i = 0; i < N + 2; i++) {
    const res = await httpReq(base, r, { headers, timeout: T, agent });
    if (res.erro) { falhas++; erro = res.erro; if (i === 0) break; continue; }
    if (i >= 2) tempos.push(res.ms);
    if (i === 0) {
      status = res.status; ct = String(res.headers['content-type'] || '').split(';')[0] || null; bytes = res.text.length;
      if (/json/.test(ct || '') || /^\s*[[{]/.test(res.text)) { try { formato = shape(JSON.parse(res.text)); } catch {} }
    }
    if (res.status >= 500) falhas++;
  }
  const row = { method, path: r.path, status, contentType: ct, bytes, formato, p50: pct(tempos, 0.5), p95: pct(tempos, 0.95), falhas, erro: status == null ? erro : undefined };
  resultado.rotas[key] = row;
  L(`${key.padEnd(32)} ${status ?? 'ERRO ' + erro}  p50 ${row.p50 ?? '-'} ms  p95 ${row.p95 ?? '-'} ms${falhas ? `  falhas ${falhas}` : ''}${formato ? '' : '  (sem JSON)'}`);
}
mkdir(outDir);
const f = path.join(outDir, `${label}.json`);
fs.writeFileSync(f, JSON.stringify(resultado, null, 2));
L(`\nsalvo: ${path.relative(process.cwd(), f)}\n`);
agent.destroy();
