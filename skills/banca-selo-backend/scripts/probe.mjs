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
//         --header-b "Authorization: Bearer <token de OUTRO usuario>" (repetivel): BOLA/IDOR (OWASP API1)
//         --sem-seguranca (pula as sondas de seguranca abaixo)
//
// Sondas de seguranca da API (OWASP API Security Top 10 2023), 1 requisicao extra por rota GET:
//   - com --header: a rota tambem e chamada SEM os cabecalhos; 2xx com o mesmo formato = responde sem autenticacao (API2)
//   - com --header-b: rota com id no caminho e chamada com a outra identidade; 2xx com o mesmo corpo = BOLA (API1)
//   - stack trace / caminho de arquivo no corpo, X-Powered-By/versao no Server, falta de nosniff (API8)
//   - rota que nao existe: deve dar 404 (nao 200 nem 500)
//
// Seguranca: so GET/HEAD/OPTIONS por padrao; so localhost por padrao. Cabecalhos nao vao para o JSON.
// --compare sai com codigo 1 se houver mudanca que quebra contrato. Latencia aqui e so informacao
// (poucas amostras, sem medir ruido): regressao de desempenho quem acusa e o bench.mjs --compare.

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { args, list, mkdir, readJson, routesFrom, pct, httpReq, headersFrom, hash } from './_lib.mjs';

const o = args();
const L = (s) => console.log(s);

// ---------- formato da resposta ----------
// objeto -> { chave: formato }, array -> [formato do 1o item], primitivo -> nome do tipo
const shape = (v, d = 0) => {
  if (d > 6) return '...';
  if (v === null) return 'null';
  if (Array.isArray(v)) return v.length ? [shape(v[0], d + 1)] : ['vazio'];
  if (typeof v === 'object')
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, shape(v[k], d + 1)]),
    );
  return typeof v;
};
// achata em caminhos: { "user.id": "number", "items[]": "array", "items[].name": "string" }
const flat = (s, p = '$', acc = {}) => {
  if (Array.isArray(s)) {
    acc[p] = 'array';
    if (s[0] !== 'vazio') flat(s[0], p + '[]', acc);
    else acc[p + '[]'] = 'vazio';
  } else if (s && typeof s === 'object') {
    acc[p] = 'object';
    for (const k of Object.keys(s)) flat(s[k], `${p}.${k}`, acc);
  } else acc[p] = s;
  return acc;
};

// ---------- comparar ----------
if (o.compare) {
  const [fa, fb] = [o.compare, o._[0]].map(String);
  const A = readJson(fa),
    B = readJson(fb);
  if (!A || !B) {
    console.error('Uso: --compare out/probe/before.json out/probe/after.json');
    process.exit(2);
  }
  const rotas = [...new Set([...Object.keys(A.rotas), ...Object.keys(B.rotas)])];
  const res = [];
  for (const r of rotas) {
    const a = A.rotas[r],
      b = B.rotas[r];
    const item = { rota: r, quebra: [], aviso: [], info: [] };
    if (!a) {
      item.info.push('rota nova');
      res.push(item);
      continue;
    }
    if (!b) {
      item.quebra.push('rota nao medida no depois');
      res.push(item);
      continue;
    }
    if (a.status == null && b.status != null) item.info.push(`rota voltou a responder: ${a.erro || 'erro'} -> ${b.status}`);
    else if (a.status >= 500 && b.status != null && b.status < 500) item.info.push(`erro corrigido: status ${a.status} -> ${b.status}`);
    else if (a.status !== b.status)
      (b.status >= 500 || b.erro ? item.quebra : Math.floor(a.status / 100) !== Math.floor(b.status / 100) ? item.quebra : item.aviso).push(
        `status ${a.status} -> ${b.status ?? b.erro}`,
      );
    if (a.status != null && a.contentType !== b.contentType) item.aviso.push(`content-type ${a.contentType} -> ${b.contentType}`);
    if (a.formato && b.formato) {
      const fa2 = flat(a.formato),
        fb2 = flat(b.formato);
      // array vazio num dos lados: o formato do item nao da pra comparar
      const sobVazio = (f, k) => Object.keys(f).some((x) => f[x] === 'vazio' && k.startsWith(x));
      for (const k of Object.keys(fa2)) {
        if (fa2[k] === 'vazio' || fb2[k] === 'vazio') continue;
        if (!(k in fb2) && sobVazio(fb2, k)) {
          if (!item.aviso.some((x) => x.startsWith('array vazio')))
            item.aviso.push(
              `array vazio no depois: formato do item nao verificado (${Object.keys(fb2)
                .filter((x) => fb2[x] === 'vazio')
                .join(', ')})`,
            );
          continue;
        }
        if (!(k in fb2)) item.quebra.push(`campo removido: ${k}`);
        else if (fa2[k] !== fb2[k] && !(fa2[k] === 'null' || fb2[k] === 'null')) item.quebra.push(`tipo mudou: ${k} ${fa2[k]} -> ${fb2[k]}`);
        else if (fa2[k] !== fb2[k]) item.aviso.push(`nulabilidade mudou: ${k} ${fa2[k]} -> ${fb2[k]}`);
      }
      for (const k of Object.keys(fb2)) if (!(k in fa2) && fb2[k] !== 'vazio' && !sobVazio(fa2, k)) item.info.push(`campo novo: ${k}`);
    } else if (a.formato && !b.formato) item.quebra.push('resposta deixou de ser JSON');
    if (a.p95 != null && b.p95 != null) {
      const d = b.p95 - a.p95,
        p = a.p95 ? (d / a.p95) * 100 : 0;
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
  const camel = new Map(),
    snake = new Map();
  for (const [rota, b] of Object.entries(B.rotas)) {
    if (!b.formato) continue;
    const chaves = Object.keys(flat(b.formato))
      .map((k) => k.split('.').pop().replace('[]', ''))
      .filter((k) => k && k !== '$');
    for (const k of chaves) {
      if (/^[a-z]+[A-Z]/.test(k)) camel.set(k, rota);
      else if (/^[a-z]+_[a-z]/.test(k)) snake.set(k, rota);
    }
    if (
      b.status >= 200 &&
      b.status < 300 &&
      b.formato &&
      !Array.isArray(b.formato) &&
      typeof b.formato === 'object' &&
      ('error' in b.formato || 'erro' in b.formato)
    ) {
      defeitos.push({ rota, tipo: 'erro-com-status-200', detalhe: `status ${b.status} com chave "${'error' in b.formato ? 'error' : 'erro'}" no corpo` });
    }
  }
  // seguranca (OWASP API Top 10): medido no "depois"
  for (const [rota, b] of Object.entries(B.rotas)) {
    const sg = b.seguranca || {};
    // protegida = a rota foi declarada em --protegidas (exige login): ai responder sem auth e defeito
    // de verdade. Sem a declaracao, rota publica (/health, catalogo) daria falso positivo: vira suspeita.
    const protegida = !!b.protegida;
    if (sg.semAuth && sg.semAuth.mesmoFormato)
      defeitos.push({
        rota,
        tipo: 'responde-sem-autenticacao',
        protegida,
        detalhe: `status ${sg.semAuth.status} sem os cabecalhos de autenticacao, com o mesmo formato da resposta autenticada (OWASP API2)`,
      });
    if (sg.identidadeB && sg.identidadeB.mesmoCorpo)
      defeitos.push({
        rota,
        tipo: 'outra-identidade-le-o-mesmo-objeto',
        protegida,
        detalhe: `--header-b leu exatamente o mesmo objeto (status ${sg.identidadeB.status}): confira se o dono e checado (BOLA, OWASP API1)`,
      });
    if (sg.trace) defeitos.push({ rota, tipo: 'stack-trace-na-resposta', detalhe: 'corpo da resposta tem stack trace ou caminho de arquivo do servidor' });
    if (sg.vazaVersao) defeitos.push({ rota, tipo: 'cabecalho-revela-tecnologia', detalhe: sg.vazaVersao });
    if (sg.semNosniff) defeitos.push({ rota, tipo: 'sem-x-content-type-options', detalhe: 'falta X-Content-Type-Options: nosniff' });
  }
  const ne = B.naoExiste;
  if (ne && ne.status != null && ![401, 403, 404].includes(ne.status))
    defeitos.push({ rota: ne.path, tipo: 'rota-inexistente-nao-da-404', detalhe: `rota que nao existe respondeu ${ne.status}` });
  if (ne && ne.trace) defeitos.push({ rota: ne.path, tipo: 'stack-trace-na-resposta', detalhe: 'pagina de erro da rota inexistente mostra stack trace' });
  if (camel.size && snake.size) {
    const ex = (m) =>
      [...m]
        .slice(0, 2)
        .map(([k, r]) => `${k} (${r})`)
        .join(', ');
    defeitos.push({ rota: '(api)', tipo: 'casing-misto', detalhe: `camelCase ${ex(camel)} e snake_case ${ex(snake)}: escolha um e use em toda a API` });
  }
  // rota sem resposta nos dois lados: contrato nao foi medido (nunca "igual")
  const semResposta = Object.entries(B.rotas)
    .filter(([, b]) => b.status == null)
    .map(([k, b]) => `${k} (${b.erro || 'sem resposta'})`);
  const cobertura = { authTestado: !!B.authTestado, bolaTestado: !!B.bolaTestado, protegidas: B.protegidas || [] };
  fs.writeFileSync(out, JSON.stringify({ antes: fa, depois: fb, quebras, defeitos, semResposta, cobertura, rotas: res }, null, 2));
  L('\nBANCA-SELO BACKEND — antes x depois\n');
  for (const r of res) {
    L(r.rota);
    r.quebra.forEach((x) => L(`  QUEBRA  ${x}`));
    r.aviso.forEach((x) => L(`  aviso   ${x}`));
    r.info.forEach((x) => L(`  info    ${x}`));
    if (!r.quebra.length && !r.aviso.length && !r.info.length) L('  igual');
  }
  if (defeitos.length) {
    L('\ndefeitos de contrato (no depois):');
    defeitos.forEach((d) => L(`  ${d.tipo}  ${d.rota}  ${d.detalhe}`));
  }
  if (semResposta.length) L(`\nsem resposta no depois (contrato nao medido): ${semResposta.join('; ')}`);
  L(`\n${quebras} quebra(s) de contrato (latencia: use bench.mjs --compare)`);
  L(`relatorio: ${path.relative(process.cwd(), out)}\n`);
  process.exit(quebras ? 1 : 0);
}

// ---------- medir ----------
const N = Number(o.n) || 20,
  T = Number(o.timeout) || 10000;
const { base, rotas, headers } = routesFrom(o, N);
const label = o.label && o.label !== true ? String(o.label) : 'run';
const outDir = path.resolve(o.out && o.out !== true ? o.out : 'out/probe');

const headersB = headersFrom(o['header-b']);
// --protegidas "GET /pedidos/1,GET /conta" (ou "*"): rotas que EXIGEM login. So nelas "responde sem
// autenticacao" e BOLA viram teto; nas demais sao suspeita (rota publica responde sem login de proposito).
const protegidas = list(o.protegidas, []).map((s) => (s === '*' ? '*' : /^[A-Z]+\s/.test(s) ? s : `GET ${s}`));
const ehProtegida = (key) => protegidas.includes('*') || protegidas.includes(key);
const resultado = {
  data: new Date().toISOString(),
  url: base,
  n: N,
  rotas: {},
  authTestado: Object.keys(headers).length > 0,
  bolaTestado: Object.keys(headersB).length > 0,
  protegidas,
};
// stack trace (Python, Node, Java, Go) ou caminho absoluto de arquivo do servidor no corpo
const TRACE =
  /Traceback \(most recent call last\)|\n\s+at [\w.<>$]+ \(?[^\s()]+:\d+:\d+\)?|Exception in thread|^panic: |\bat [\w.$]+\([\w]+\.java:\d+\)|\/(?:home|var\/www|usr\/src\/app|app|srv)\/[\w./-]+\.(?:js|ts|py|rb|php|go):\d+|[A-Z]:\\(?:Users|inetpub)\\[^\s"]+\.(?:js|ts|py|cs|php):\d+/m;
const ID_NO_CAMINHO = /\/(\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{24})(\/|$|\?)/i;
const formatoDe = (x) => {
  try {
    return JSON.stringify(shape(JSON.parse(x.text)));
  } catch {
    return null;
  }
};
// 1 requisicao extra por identidade; so GET (nao repete escrita)
async function sondas(r, primeira) {
  const sg = {},
    txt = primeira.text || '',
    h = primeira.headers || {};
  if (TRACE.test(txt)) sg.trace = true;
  const v = [h['x-powered-by'] && `X-Powered-By: ${h['x-powered-by']}`, /\d/.test(h.server || '') && `Server: ${h.server}`].filter(Boolean);
  if (v.length) sg.vazaVersao = v.join('; ');
  if (!/nosniff/i.test(h['x-content-type-options'] || '')) sg.semNosniff = true;
  if (r.method !== 'GET') return sg;
  if (Object.keys(headers).length) {
    const s = await httpReq(base, { ...r, headers: {} }, { timeout: T });
    if (!s.erro)
      sg.semAuth = { status: s.status, mesmoFormato: s.status >= 200 && s.status < 300 && formatoDe(s) !== null && formatoDe(s) === formatoDe(primeira) };
  }
  if (Object.keys(headersB).length && ID_NO_CAMINHO.test(r.path)) {
    const s = await httpReq(base, r, { headers: { ...headers, ...headersB }, timeout: T });
    if (!s.erro) sg.identidadeB = { status: s.status, mesmoCorpo: s.status >= 200 && s.status < 300 && txt.length > 2 && hash(s.text || '') === hash(txt) };
  }
  return sg;
}
const agent = new (new URL(base).protocol === 'https:' ? https : http).Agent({ keepAlive: true, maxSockets: 1 });
L(`\nBANCA-SELO BACKEND — medindo ${rotas.length} rota(s) em ${base} (${N}x cada)\n`);
for (const r of rotas) {
  const method = r.method,
    key = `${method} ${r.path}`;
  const tempos = [];
  let status = null,
    ct = null,
    formato = null,
    falhas = 0,
    erro = null,
    bytes = null,
    seguranca;
  for (let i = 0; i < N + 2; i++) {
    const res = await httpReq(base, r, { headers, timeout: T, agent });
    if (res.erro) {
      falhas++;
      erro = res.erro;
      if (i === 0) break;
      continue;
    }
    if (i >= 2) tempos.push(res.ms);
    if (i === 0) {
      status = res.status;
      ct = String(res.headers['content-type'] || '').split(';')[0] || null;
      bytes = res.text.length;
      if (/json/.test(ct || '') || /^\s*[[{]/.test(res.text)) formato = formatoDe(res) ? JSON.parse(formatoDe(res)) : null; // corpo invalido: sem formato
      if (!o['sem-seguranca']) seguranca = await sondas(r, res);
    }
    if (res.status >= 500) falhas++;
  }
  const latencia = { p50: pct(tempos, 0.5), p95: pct(tempos, 0.95) };
  const row = {
    method,
    path: r.path,
    status,
    contentType: ct,
    bytes,
    formato,
    ...latencia,
    falhas,
    erro: status == null ? erro : undefined,
    seguranca,
    protegida: ehProtegida(key) || undefined,
  };
  resultado.rotas[key] = row;
  L(
    `${key.padEnd(32)} ${status ?? 'ERRO ' + erro}  p50 ${row.p50 ?? '-'} ms  p95 ${row.p95 ?? '-'} ms${falhas ? `  falhas ${falhas}` : ''}${formato ? '' : '  (sem JSON)'}`,
  );
}
if (!o['sem-seguranca']) {
  const p = `/__banca_selo_nao_existe_${Date.now().toString(36)}`;
  const s = await httpReq(base, { method: 'GET', path: p }, { headers, timeout: T });
  resultado.naoExiste = { path: p, status: s.status ?? null, trace: !s.erro && TRACE.test(s.text || '') };
  const sg = Object.entries(resultado.rotas).flatMap(([k, x]) => {
    const g = x.seguranca || {};
    return [
      g.semAuth && g.semAuth.mesmoFormato && `${k}: responde sem autenticacao`,
      g.identidadeB && g.identidadeB.mesmoCorpo && `${k}: outra identidade le o mesmo objeto`,
      g.trace && `${k}: stack trace no corpo`,
    ].filter(Boolean);
  });
  L(`\nseguranca ........ ${sg.length ? sg.join('; ') : 'ok'}; rota inexistente -> ${resultado.naoExiste.status ?? 'erro'}`);
  if (!Object.keys(headers).length) L('  (sem --header: autenticacao nao testada)');
  if (!Object.keys(headersB).length) L('  (sem --header-b: BOLA/IDOR nao testado)');
}
mkdir(outDir);
const f = path.join(outDir, `${label}.json`);
fs.writeFileSync(f, JSON.stringify(resultado, null, 2));
L(`\nsalvo: ${path.relative(process.cwd(), f)}\n`);
agent.destroy();
