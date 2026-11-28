#!/usr/bin/env node
// Nota MEDIDA de desempenho e de conectividade/recursos do backend que esta rodando.
//
//   node bench.mjs --url http://localhost:3000 --routes "GET /health,GET /api/itens" --label after
//   node bench.mjs --compare out/bench/before.json out/bench/after.json
//
// Por rota e por nivel de concorrencia (--c 1,10), durante --duration segundos cada:
//   latencia p50/p95/p99, vazao (req/s), erros, timeouts, 5xx/429,
//   reuso de conexao (keep-alive), versao HTTP, compressao, cabecalhos de cache, tamanho da resposta.
// Do processo do servidor (achado pela porta, ou --pid): CPU %, memoria (pico e crescimento),
//   threads e handles (Windows) - crescimento sem voltar = suspeita de vazamento.
//
// Opcoes: --c <niveis> (padrao 1,10), --duration <s> por nivel (padrao 4), --rounds <n> rodadas no
//         nivel 1 para medir ruido (padrao 3), --timeout <ms> por requisicao (padrao 10000),
//         --max-req <n> requisicoes por nivel (padrao 600; para no que vier primeiro com --duration),
//         --budget-p95 <ms> (padrao 200), --budget-mem <MB> (padrao 512), --pid <pid>, --no-recursos,
//         --log <arquivo> (stdout/stderr do servidor: pontua a saida no console - ruido, stack trace,
//         segredo, repeticao, data/hora e nivel),
//         --header "Nome: valor" (repetivel), --routes-file, --allow-write, --allow-remote,
//         --label (padrao run), --out <pasta> (padrao out/bench), --limiar <pct> no --compare (padrao 25)
//
// Saida: out/bench/<label>.json com "notas": { desempenho, conectividade-recursos } (1-10 + motivos).
// Passe esse arquivo (ou o compare.json) para check.mjs --bench: a nota medida vira teto.
// NAO aponte para rotas que chamam API externa (YouTube, Stripe...): a carga vai pra la e da rate limit.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { spawn, spawnSync } from 'node:child_process';
import { args, list, mkdir, readJson, routesFrom, pct, SECRETS, PLACEHOLDER } from './_lib.mjs';

const o = args();
const L = (s) => console.log(s);
const WIN = process.platform === 'win32';
// tipos de erro de rede vistos em todos os niveis de uma rota (ex.: " ECONNRESET,TIMEOUT")
const tiposErro = (r) => {
  const t = [...new Set(r.niveis.flatMap((x) => x.tiposErro))];
  return t.length ? ' ' + t.join(',') : '';
};
const faixa = (v, cortes, notas) => {
  for (let i = 0; i < cortes.length; i++) if (v <= cortes[i]) return notas[i];
  return notas[notas.length - 1];
};

// ======================= comparar =======================
if (o.compare) {
  const fa = String(o.compare),
    fb = String(o._[0] || '');
  const A = readJson(fa),
    B = readJson(fb);
  if (!A || !B) {
    console.error('Uso: --compare out/bench/before.json out/bench/after.json');
    process.exit(2);
  }
  const limiar = Number(o.limiar) || 25;
  const linhas = [],
    regress = [];
  for (const [k, b] of Object.entries(B.rotas)) {
    const a = A.rotas[k];
    if (!a) {
      linhas.push(`${k}: rota nova`);
      continue;
    }
    const a1 = a.niveis[0],
      b1 = b.niveis[0];
    if (a1 && b1 && a1.p95 != null && b1.p95 != null) {
      // ruido = maior espalhamento entre rodadas dos dois lados; regressao so se passar dele
      const ruido = Math.max(a.ruidoMs || 0, b.ruidoMs || 0);
      const d = b1.p95 - a1.p95,
        p = a1.p95 ? (d / a1.p95) * 100 : 0;
      const txt = `${k}: p95 ${a1.p95} -> ${b1.p95} ms (${p >= 0 ? '+' : ''}${Math.round(p)}%, ruido ±${ruido} ms)`;
      if (p > limiar && d > Math.max(5, 2 * ruido)) {
        regress.push(txt);
        linhas.push('REGRESSAO ' + txt);
      } else if (-p > limiar && -d > Math.max(5, 2 * ruido)) linhas.push('melhorou  ' + txt);
      else linhas.push('igual     ' + txt + ' (dentro do ruido)');
    }
    const am = a.niveis[a.niveis.length - 1],
      bm = b.niveis[b.niveis.length - 1];
    if (am && bm && am.c === bm.c && am.rps) {
      // vazao no nivel mais alto: soma de varios segundos, bem mais estavel que o p95
      const pv = ((bm.rps - am.rps) / am.rps) * 100;
      const txt = `${k}: vazao c=${bm.c} ${am.rps} -> ${bm.rps} req/s (${pv >= 0 ? '+' : ''}${Math.round(pv)}%); erros ${am.erros} -> ${bm.erros}`;
      if (pv < -limiar) {
        regress.push(txt);
        linhas.push('REGRESSAO ' + txt);
      } else linhas.push((pv > limiar ? 'melhorou  ' : '          ') + txt);
    }
  }
  if (A.recursos && B.recursos && A.recursos.memPicoMB && B.recursos.memPicoMB)
    linhas.push(`recursos: memoria pico ${A.recursos.memPicoMB} -> ${B.recursos.memPicoMB} MB; CPU media ${A.recursos.cpuMedia}% -> ${B.recursos.cpuMedia}%`);
  for (const crit of Object.keys(B.notas)) linhas.push(`nota ${crit}: ${A.notas[crit] ? A.notas[crit].nota : '-'} -> ${B.notas[crit].nota}`);
  const out = path.join(path.dirname(path.resolve(fb)), 'compare.json');
  fs.writeFileSync(out, JSON.stringify({ antes: fa, depois: fb, limiarPct: limiar, regressao: regress.join('; ') || null, notas: B.notas, linhas }, null, 2));
  L('\nBANCA-SELO BACKEND — bench antes x depois\n');
  linhas.forEach((x) => L(x));
  L(`\n${regress.length} regressao(oes) de latencia alem do ruido`);
  L(`relatorio: ${path.relative(process.cwd(), out)}  (passe para check.mjs --bench)\n`);
  process.exit(regress.length ? 1 : 0);
}

// ======================= medir =======================
const { base, rotas, headers } = routesFrom(o, 100);
const niveis = list(o.c, ['1', '10'])
  .map(Number)
  .filter((n) => n > 0)
  .sort((a, b) => a - b);
if (niveis[0] !== 1) niveis.unshift(1); // nivel 1 e a referencia de latencia
const DUR = (Number(o.duration) || 4) * 1000,
  ROUNDS = Math.max(1, Number(o.rounds) || 3),
  TO = Number(o.timeout) || 10000;
const MAX_REQ = Math.max(50, Number(o['max-req']) || 600); // por nivel (o nivel 1 divide entre as rodadas)
const BUDGET = Number(o['budget-p95']) || 200,
  BUDGET_MEM = Number(o['budget-mem']) || 512;
const label = o.label && o.label !== true ? String(o.label) : 'run';
const outDir = path.resolve(o.out && o.out !== true ? o.out : 'out/bench');
const U = new URL(base);
const lib = U.protocol === 'https:' ? https : http;

// ---------- processo do servidor ----------
function pidDaPorta(port) {
  if (WIN) {
    const r = spawnSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
    const l = (r.stdout || '').split(/\r?\n/).find((x) => new RegExp(`[:.]${port}\\s+\\S+\\s+(LISTENING|ESCUTANDO)`, 'i').test(x));
    return l ? Number(l.trim().split(/\s+/).pop()) : null;
  }
  const r = spawnSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8', timeout: 15000 });
  return r.status === 0 ? Number(r.stdout.trim().split(/\s+/)[0]) || null : null;
}
const port = Number(U.port) || (U.protocol === 'https:' ? 443 : 80);
const pid = o['no-recursos'] ? null : Number(o.pid) || pidDaPorta(port);

// amostrador: um processo so, imprime "cpuSeg memBytes threads handles" a cada 250 ms
function amostrador(p) {
  const amostras = [];
  if (!p) return { amostras, parar: () => {} };
  let child;
  if (WIN) {
    const ps = `$ErrorActionPreference='Stop';while($true){try{$x=Get-Process -Id ${p};"$($x.CPU) $($x.WorkingSet64) $($x.Threads.Count) $($x.HandleCount)"}catch{"fim";exit};Start-Sleep -Milliseconds 250}`;
    child = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true });
  } else {
    child = spawn('sh', ['-c', `while kill -0 ${p} 2>/dev/null; do ps -o time=,rss=,nlwp= -p ${p} 2>/dev/null || ps -o time=,rss= -p ${p}; sleep 0.25; done`]);
  }
  let buf = '';
  child.stdout.on('data', (d) => {
    buf += d;
    const ls = buf.split(/\r?\n/);
    buf = ls.pop();
    for (const l of ls) {
      const v = l.trim().split(/\s+/);
      if (v.length < 2 || v[0] === 'fim') continue;
      let cpu, mem;
      if (WIN) {
        cpu = parseFloat(v[0].replace(',', '.'));
        mem = Number(v[1]);
      } else {
        const t = v[0].split(/[:-]/).map(Number);
        cpu = t.reduce((s, x) => s * 60 + x, 0);
        mem = Number(v[1]) * 1024;
      } // ps: [dd-]hh:mm:ss, rss em KB
      if (Number.isFinite(cpu) && Number.isFinite(mem))
        amostras.push({ t: Date.now(), cpu, mem, threads: Number(v[2]) || null, handles: Number(v[3]) || null });
    }
  });
  return {
    amostras,
    parar: () => {
      try {
        child.kill();
      } catch {
        /* banca:ok amostrador ja tinha saido */
      }
    },
  };
}

// ---------- uma requisicao ----------
const agentes = new Map();
const agente = (c) => {
  if (!agentes.has(c)) agentes.set(c, new lib.Agent({ keepAlive: true, maxSockets: c }));
  return agentes.get(c);
};
function req(r, c) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const body = r.body === undefined ? null : typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
    const h = { 'accept-encoding': 'gzip, br, deflate', ...headers, ...(r.headers || {}) };
    if (body) {
      h['content-type'] ||= 'application/json';
      h['content-length'] = Buffer.byteLength(body);
    }
    const q = lib.request(
      { hostname: U.hostname, port, path: (U.pathname.replace(/\/$/, '') || '') + r.path, method: r.method, headers: h, agent: agente(c), timeout: TO },
      (res) => {
        let bytes = 0;
        res.on('data', (d) => {
          bytes += d.length;
        });
        res.on('end', () =>
          resolve({
            ms: performance.now() - t0,
            status: res.statusCode,
            reusou: q.reusedSocket,
            http: res.httpVersion,
            enc: res.headers['content-encoding'] || null,
            ct: (res.headers['content-type'] || '').split(';')[0],
            bytes,
            conn: res.headers.connection || null,
            cache: !!(res.headers.etag || res.headers['last-modified'] || res.headers['cache-control']),
          }),
        );
        res.on('error', (e) => resolve({ ms: performance.now() - t0, erro: e.code || e.message }));
      },
    );
    q.on('timeout', () => {
      q.destroy(Object.assign(new Error('timeout'), { code: 'TIMEOUT' }));
    });
    q.on('error', (e) => resolve({ ms: performance.now() - t0, erro: e.code || e.message }));
    if (body) q.write(body);
    q.end();
  });
}

// ---------- um nivel de carga ----------
// para no que vier primeiro: tempo ou numero de requisicoes (p95 fica estavel com algumas centenas;
// rota rapida batia 14 mil requisicoes por nivel sem ganhar precisao nenhuma)
async function nivel(r, c, dur, maxReq = MAX_REQ) {
  const t0 = Date.now(),
    fim = t0 + dur,
    res = [];
  await Promise.all(
    Array.from({ length: c }, async () => {
      while (Date.now() < fim && res.length < maxReq) res.push(await req(r, c));
    }),
  );
  dur = Math.max(1, Date.now() - t0); // vazao sobre o tempo real
  const ok = res.filter((x) => !x.erro && x.status < 500 && x.status !== 429);
  const tempos = ok.map((x) => x.ms);
  return {
    c,
    n: res.length,
    rps: Math.round((res.length / (dur / 1000)) * 10) / 10,
    p50: pct(tempos, 0.5),
    p95: pct(tempos, 0.95),
    p99: pct(tempos, 0.99),
    erros: res.length - ok.length,
    timeouts: res.filter((x) => x.erro === 'TIMEOUT').length,
    s5xx: res.filter((x) => x.status >= 500).length,
    s429: res.filter((x) => x.status === 429).length,
    tiposErro: [...new Set(res.filter((x) => x.erro).map((x) => x.erro))].slice(0, 5),
    reuso: res.length ? Math.round((res.filter((x) => x.reusou).length / res.length) * 100) / 100 : null,
    amostra: res.find((x) => !x.erro) || null,
  };
}

// ---------- execucao ----------
L(`\nBANCA-SELO BACKEND — bench em ${base}: ${rotas.length} rota(s), niveis c=${niveis.join(',')}, ${DUR / 1000} s cada`);
L(`servidor: ${pid ? 'PID ' + pid : 'processo nao achado (recursos nao medidos; use --pid)'}\n`);
const sampler = amostrador(pid);
// log do servidor (stdout/stderr redirecionado para um arquivo): le so o que entrar durante o bench
const logPath = o.log && o.log !== true ? path.resolve(String(o.log)) : null;
const logIni = logPath && fs.existsSync(logPath) ? fs.statSync(logPath).size : 0;
if (logPath && !fs.existsSync(logPath)) console.error(`--log: ${logPath} nao existe; a saida no console nao sera medida`);
await new Promise((r) => setTimeout(r, pid ? 700 : 0)); // linha de base em repouso
const resultado = { data: new Date().toISOString(), url: base, niveis, duracaoS: DUR / 1000, pid, rotas: {} };
for (const r of rotas) {
  const key = `${r.method} ${r.path}`;
  // aquecimento; servidor fora do ar ou porta errada: para aqui em vez de martelar por varios segundos
  const aq = await req(r, 1);
  await req(r, 1);
  if (aq.erro && /ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|HPE_/.test(aq.erro)) {
    sampler.parar();
    console.error(`\n${key}: ${aq.erro} - o servidor em ${base} nao respondeu HTTP. Confira se ele subiu (e o log dele) e a porta.\n`);
    process.exit(2);
  }
  // nivel 1 em rodadas: o espalhamento entre elas e o ruido da maquina
  const rod = [];
  for (let i = 0; i < ROUNDS; i++) rod.push(await nivel(r, 1, DUR / ROUNDS, Math.ceil(MAX_REQ / ROUNDS)));
  const tempos1 = rod.flatMap((x) => (x.p95 != null ? [x.p95] : []));
  const junto = rod.reduce(
    (a, x) => ({ ...x, n: a.n + x.n, erros: a.erros + x.erros, timeouts: a.timeouts + x.timeouts, s5xx: a.s5xx + x.s5xx, s429: a.s429 + x.s429 }),
    { n: 0, erros: 0, timeouts: 0, s5xx: 0, s429: 0 },
  );
  junto.p95 = pct(tempos1, 0.5);
  junto.rps = Math.round((rod.reduce((s, x) => s + x.rps, 0) / rod.length) * 10) / 10;
  junto.p50 = pct(
    rod.map((x) => x.p50).filter((x) => x != null),
    0.5,
  );
  junto.p99 = Math.max(...rod.map((x) => x.p99 || 0)) || null;
  const nivs = [junto];
  for (const c of niveis.slice(1)) nivs.push(await nivel(r, c, DUR));
  const am = nivs.map((x) => x.amostra).find(Boolean);
  const row = {
    niveis: nivs.map(({ amostra, ...x }) => x),
    ruidoMs: tempos1.length > 1 ? Math.round((Math.max(...tempos1) - Math.min(...tempos1)) * 10) / 10 : 0,
    http: am && am.http,
    compressao: am && am.enc,
    contentType: am && am.ct,
    bytes: am && am.bytes,
    cacheHeaders: am && am.cache,
    connectionClose: am && /close/i.test(am.conn || ''),
  };
  resultado.rotas[key] = row;
  L(`${key}`);
  for (const n of row.niveis) {
    const lat = `p50 ${n.p50 ?? '-'}  p95 ${n.p95 ?? '-'}  p99 ${n.p99 ?? '-'} ms`;
    const erros = `erros ${n.erros}${n.timeouts ? ` (timeouts ${n.timeouts})` : ''}`;
    const reuso = n.reuso == null ? '-' : Math.round(n.reuso * 100) + '%';
    L(`  c=${String(n.c).padEnd(3)} ${String(n.rps).padStart(7)} req/s  ${lat}  ${erros}  reuso ${reuso}`);
  }
  L(
    `  HTTP/${row.http || '?'}  ${row.contentType || '?'}  ${row.bytes ?? '?'} B  compressao ${row.compressao || 'nao'}  cache ${row.cacheHeaders ? 'sim' : 'nao'}  ruido ±${row.ruidoMs} ms\n`,
  );
}
await new Promise((r) => setTimeout(r, pid ? 1500 : 0)); // repouso depois da carga: memoria volta?
sampler.parar();

// ---------- recursos ----------
let recursos = null;
const S = sampler.amostras;
if (S.length >= 3) {
  const MB = (b) => Math.round(b / 1048576);
  const ini = S[0],
    fim = S[S.length - 1];
  const cpuMedia = Math.round(((fim.cpu - ini.cpu) / ((fim.t - ini.t) / 1000)) * 100);
  const hs = S.map((s) => s.handles).filter(Boolean),
    ts = S.map((s) => s.threads).filter(Boolean);
  recursos = {
    amostras: S.length,
    nucleos: os.cpus().length,
    cpuMedia,
    memInicioMB: MB(ini.mem),
    memPicoMB: MB(Math.max(...S.map((s) => s.mem))),
    memFimMB: MB(fim.mem),
    threadsInicio: ts[0] || null,
    threadsPico: ts.length ? Math.max(...ts) : null,
    threadsFim: ts[ts.length - 1] || null,
    handlesInicio: hs[0] || null,
    handlesFim: hs[hs.length - 1] || null,
  };
}
resultado.recursos = recursos;

// ---------- saida no console do servidor ----------
let consoleInfo = null;
if (logPath && fs.existsSync(logPath)) {
  const fd = fs.openSync(logPath, 'r'),
    tam = fs.statSync(logPath).size;
  const buf = Buffer.alloc(Math.max(0, Math.min(tam - logIni, 32 * 1024 * 1024)));
  fs.readSync(fd, buf, 0, buf.length, logIni);
  fs.closeSync(fd);
  const linhas = buf
    .toString('utf8')
    .replace(/\x1b\[[0-9;]*m/g, '')
    .split(/\r?\n/)
    .filter((l) => l.trim());
  const reqs = Object.values(resultado.rotas).reduce((s, r) => s + r.niveis.reduce((a, n) => a + n.n, 0), 0) + rotas.length * 2;
  const ACESSO = /"(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) \S+ HTTP\/[\d.]+" \d{3}|\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) \/\S* (HTTP\/[\d.]+ )?\d{3}\b/;
  const TRACE = /Traceback \(most recent call last\)|^\s+at .+[:(]\d+:\d+\)?$|Exception in thread|^panic: |UnhandledPromiseRejection|^\s+File ".+", line \d+/;
  const TEMPO = /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}|\[\d{2}\/\w{3}\/\d{4}[: ]\d{2}:\d{2}|\b\d{2}:\d{2}:\d{2}\b|"(time|timestamp|ts)"\s*:/i;
  const NIVEL = /\b(TRACE|DEBUG|INFO|WARN(ING)?|ERROR|FATAL|CRITICAL)\b|level[=:]|"level"\s*:/i;
  const acesso = linhas.filter((l) => ACESSO.test(l));
  const app = linhas.filter((l) => !ACESSO.test(l));
  // cada bloco de linhas de trace seguidas conta como 1 trace
  let traces = 0;
  linhas.forEach((l, i) => {
    if (TRACE.test(l) && (i === 0 || !TRACE.test(linhas[i - 1]))) traces++;
  });
  const segredosLog = linhas.filter((l) =>
    SECRETS.some(([, re]) => {
      const m = l.match(re);
      return m && !PLACEHOLDER.test(m[0]);
    }),
  ).length;
  const estrut = linhas.length ? linhas.filter((l) => TEMPO.test(l) && NIVEL.test(l)).length / linhas.length : 1;
  const norm = (l) => l.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().slice(0, 200);
  const freq = new Map();
  for (const l of app) {
    if (TRACE.test(l)) continue;
    const k = norm(l);
    freq.set(k, (freq.get(k) || 0) + 1);
  }
  const [maisRep, nRep] = [...freq].sort((a, b) => b[1] - a[1])[0] || ['', 0];
  consoleInfo = {
    arquivo: path.relative(process.cwd(), logPath),
    linhas: linhas.length,
    requisicoes: reqs,
    linhasPorReq: Math.round((linhas.length / reqs) * 100) / 100,
    acessoPorReq: Math.round((acesso.length / reqs) * 100) / 100,
    appPorReq: Math.round((app.length / reqs) * 100) / 100,
    traces,
    segredos: segredosLog,
    estruturadoPct: Math.round(estrut * 100),
    longas: linhas.filter((l) => l.length > 500).length,
    repetida: nRep > 20 && nRep > app.length * 0.1 ? { vezes: nRep, linha: maisRep.slice(0, 80) } : null,
  };
}
resultado.console = consoleInfo;

// ---------- notas ----------
const sub = (nome, nota, motivo) => ({ nome, nota, motivo });
const D = [],
  C = [];
const todas = Object.entries(resultado.rotas);
for (const [k, r] of todas) {
  const n1 = r.niveis[0],
    nm = r.niveis[r.niveis.length - 1];
  if (n1.p95 != null)
    D.push(sub('latencia', faixa(n1.p95, [BUDGET / 2, BUDGET, BUDGET * 2, BUDGET * 5], [10, 8, 6, 4, 2]), `${k}: p95 ${n1.p95} ms (orcamento ${BUDGET} ms)`));
  if (nm.c > 1 && n1.p95 && nm.p95 != null) {
    const x = nm.p95 / n1.p95;
    // degradar so pesa quando o tempo absoluto sob carga tambem estoura o orcamento:
    // 3 ms -> 25 ms e 8x, mas ninguem sente. Nota = a melhor das duas leituras.
    const porRazao = faixa(x, [1.5, 3, 6], [10, 8, 6, 4]);
    const porTempo = faixa(nm.p95, [BUDGET / 2, BUDGET, BUDGET * 2, BUDGET * 5], [10, 8, 6, 4, 2]);
    D.push(sub('escala', Math.max(porRazao, porTempo), `${k}: p95 com c=${nm.c} e ${Math.round(x * 10) / 10}x o de c=1 (vazao ${n1.rps} -> ${nm.rps} req/s)`));
  }
  const tot = r.niveis.reduce((s, x) => s + x.n, 0),
    err = r.niveis.reduce((s, x) => s + x.erros, 0),
    to = r.niveis.reduce((s, x) => s + x.timeouts, 0);
  const taxa = tot ? err / tot : 1;
  C.push(
    sub(
      'erros',
      faixa(taxa, [0, 0.001, 0.01, 0.05], [10, 8, 6, 4, 2]),
      `${k}: ${err}/${tot} com erro (${Math.round(taxa * 1000) / 10}%)${tiposErro(r)}${r.niveis.some((x) => x.s429) ? ' (inclui 429)' : ''}`,
    ),
  );
  if (to) C.push(sub('timeouts', 6, `${k}: ${to} timeout(s) de ${TO} ms`));
  const reuso = nm.reuso ?? n1.reuso;
  if (reuso != null)
    C.push(
      sub(
        'keep-alive',
        reuso >= 0.9 ? 10 : reuso >= 0.5 ? 8 : 6,
        `${k}: ${Math.round(reuso * 100)}% das requisicoes reusaram conexao${reuso < 0.5 ? ` (HTTP/${r.http}${r.connectionClose ? ', Connection: close' : ''}: abre conexao nova a cada requisicao)` : ''}`,
      ),
    );
  if (r.bytes > 1024 && /json|text|javascript|xml/.test(r.contentType || '') && !r.compressao)
    C.push(sub('compressao', 8, `${k}: ${r.contentType} de ${Math.round(r.bytes / 1024)} KB sem compressao`));
}
if (recursos) {
  const cresc = recursos.memFimMB - recursos.memInicioMB;
  if (cresc > 50 && cresc > recursos.memInicioMB * 0.3)
    C.push(
      sub('memoria', 6, `memoria ${recursos.memInicioMB} -> ${recursos.memFimMB} MB e nao voltou depois da carga (suspeita de vazamento ou cache sem limite)`),
    );
  else C.push(sub('memoria', recursos.memPicoMB <= BUDGET_MEM ? 10 : 6, `memoria pico ${recursos.memPicoMB} MB (orcamento ${BUDGET_MEM} MB)`));
  if (recursos.handlesInicio && recursos.handlesFim - recursos.handlesInicio > Math.max(200, recursos.handlesInicio * 0.5))
    C.push(sub('handles', 6, `handles ${recursos.handlesInicio} -> ${recursos.handlesFim} depois da carga (sockets/arquivos nao fechados?)`));
  if (recursos.threadsFim && recursos.threadsInicio && recursos.threadsFim - recursos.threadsInicio > Math.max(20, recursos.threadsInicio))
    C.push(sub('threads', 6, `threads ${recursos.threadsInicio} -> ${recursos.threadsFim} depois da carga (thread por requisicao sem limite?)`));
} else C.push(sub('recursos', 8, 'CPU/memoria do servidor nao medidos (processo nao achado pela porta; use --pid)'));

const nota = (subs) => {
  if (!subs.length) return { nota: null, motivos: ['nada medido'], sub: [] };
  const n = Math.min(...subs.map((s) => s.nota));
  // mesmo problema em varias rotas vira uma linha so: "keep-alive (6 rotas): ..."
  const piores = subs.filter((s) => s.nota === n && n < 10),
    grupos = new Map();
  for (const s of piores) (grupos.get(s.nome) || grupos.set(s.nome, []).get(s.nome)).push(s.motivo);
  const motivos = [...grupos].map(([nome, ms]) => (ms.length > 1 ? `${nome} (${ms.length} rotas): ${ms[0]}; ...` : `${nome}: ${ms[0]}`));
  return { nota: n, motivos, sub: subs };
};
// console: o terminal do servidor deve ficar limpo e objetivo sob carga
const K = [];
if (consoleInfo) {
  const ci = consoleInfo;
  if (ci.segredos) K.push(sub('segredo-no-log', 4, `${ci.segredos} linha(s) do log com cara de segredo/token (valores omitidos)`));
  if (ci.traces) K.push(sub('stack-trace', ci.traces > reqsOk() * 0.01 ? 4 : 6, `${ci.traces} stack trace(s) no console durante a carga`));
  if (ci.appPorReq > 1) K.push(sub('ruido', 6, `${ci.appPorReq} linhas de aplicacao por requisicao (print/log em todo request)`));
  else if (ci.appPorReq > 0.1) K.push(sub('ruido', 8, `${ci.appPorReq} linhas de aplicacao por requisicao`));
  if (ci.acessoPorReq >= 0.5)
    K.push(sub('log-de-acesso', 8, `log de acesso: ${ci.acessoPorReq} linha por requisicao no terminal (mande pra arquivo ou nivel DEBUG)`));
  if (ci.repetida) K.push(sub('repeticao', 6, `mesma linha ${ci.repetida.vezes}x: "${ci.repetida.linha}"`));
  if (ci.linhas && ci.estruturadoPct < 80) K.push(sub('formato', 8, `so ${ci.estruturadoPct}% das linhas tem data/hora e nivel (INFO/WARN/ERROR)`));
  if (ci.longas) K.push(sub('linhas-longas', 8, `${ci.longas} linha(s) com mais de 500 caracteres (dump de objeto no console?)`));
  if (!K.length) K.push(sub('limpo', 10, `${ci.linhas} linha(s) em ${ci.requisicoes} requisicoes, com data/hora e nivel`));
}
function reqsOk() {
  return Object.values(resultado.rotas).reduce((s, r) => s + r.niveis.reduce((a, n) => a + n.n - n.erros, 0), 0);
}
// OWASP API4 (consumo sem limite): nenhuma 429 sob carga vira observacao, nao nota (rota interna pode nao precisar)
resultado.observacoes = todas
  .filter(([, r]) => r.niveis.length > 1 && !r.niveis.some((x) => x.s429) && r.niveis[r.niveis.length - 1].n >= 100)
  .map(([k, r]) => `${k}: nenhum 429 a ${r.niveis[r.niveis.length - 1].rps} req/s (sem limite de taxa; se a rota e publica, limite por IP/token)`);
resultado.notas = {
  desempenho: nota(D),
  'conectividade-recursos': nota(C),
  console: consoleInfo ? nota(K) : { nota: null, motivos: ['nao medido: passe --log com o arquivo onde o servidor escreve stdout/stderr'], sub: [] },
};

mkdir(outDir);
const f = path.join(outDir, `${label}.json`);
fs.writeFileSync(f, JSON.stringify(resultado, null, 2));
if (recursos) {
  const re = recursos;
  const mem = `memoria ${re.memInicioMB} -> pico ${re.memPicoMB} -> ${re.memFimMB} MB`;
  const thr = re.threadsInicio ? `, threads ${re.threadsInicio} -> ${re.threadsFim}` : '';
  const hnd = re.handlesInicio ? `, handles ${re.handlesInicio} -> ${re.handlesFim}` : '';
  L(`recursos: CPU media ${re.cpuMedia}% de 1 nucleo (${re.nucleos} na maquina), ${mem}${thr}${hnd}`);
}
if (consoleInfo) {
  const ci = consoleInfo;
  const porReq = `${ci.linhasPorReq}/req: acesso ${ci.acessoPorReq}, app ${ci.appPorReq}`;
  L(`console: ${ci.linhas} linha(s) em ${ci.requisicoes} req (${porReq}), traces ${ci.traces}, segredos ${ci.segredos}, ${ci.estruturadoPct}% com data/hora e nivel`);
}
if (resultado.observacoes.length) {
  L('\nobservacoes:');
  resultado.observacoes.slice(0, 5).forEach((x) => L(`  ${x}`));
}
L('\nNOTAS MEDIDAS');
for (const [k, v] of Object.entries(resultado.notas)) {
  L(`  ${k}: ${v.nota ?? '-'}`);
  v.motivos.forEach((m) => L(`    - ${m}`));
}
L(`\nsalvo: ${path.relative(process.cwd(), f)}  (passe para check.mjs --bench)\n`);
for (const a of agentes.values()) a.destroy();
