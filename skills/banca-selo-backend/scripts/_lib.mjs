// Utilitarios dos scripts da banca-selo · backend.
// Sem dependencias: so Node 18+ (http, zlib).
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

import { readJson, list } from './comum/processo.mjs';

// Codigo compartilhado com a banca-selo-auditoria (scripts/comum/: copia sincronizada, conferida por teste).
export * from './comum/processo.mjs';
export * from './comum/git.mjs';
export * from './comum/arquivos.mjs';
export * from './comum/segredos.mjs';
export * from './comum/plano.mjs';
export * from './comum/detectores.mjs';

// URL local? (localhost, 127.x, ::1, 0.0.0.0)
export const isLocal = (u) => {
  try {
    const h = new URL(u).hostname;
    return /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|::1|0\.0\.0\.0)$/i.test(h);
  } catch {
    return false;
  }
};

// ---------- rotas (probe e bench) ----------
// Git Bash (MSYS) troca "/rota" por "C:/Program Files/Git/rota" antes de chegar ao Node
export const unmsys = (p) => p.replace(/^[a-z]:[\\/](?:program files(?: \(x86\))?[\\/])?git[\\/]?/i, '/').replace(/\\/g, '/');

// "Nome: valor" repetivel -> objeto (valor pode ter ; como em Cookie)
export function headersFrom(v) {
  const h = {};
  for (const x of [].concat(v || []).filter((y) => y !== true)) {
    const i = String(x).indexOf(':');
    if (i > 0)
      h[String(x).slice(0, i).trim()] = String(x)
        .slice(i + 1)
        .trim();
  }
  return h;
}

// --url + --routes "GET /a,POST /b" ou --routes-file; aplica as travas de seguranca.
// Sai com codigo 2 (e mensagem) se algo for recusado.
export function routesFrom(o, n) {
  if (!o.url || o.url === true) {
    console.error('Informe --url http://localhost:PORTA');
    process.exit(2);
  }
  const base = String(o.url).replace(/\/$/, '');
  try {
    new URL(base);
  } catch {
    console.error(`--url invalida: ${base}`);
    process.exit(2);
  }
  if (!isLocal(base) && !o['allow-remote']) {
    console.error(`Recusado: ${base} nao e localhost. Use --allow-remote se for mesmo isso (ex.: staging). Nunca producao.`);
    process.exit(2);
  }
  let rotas;
  if (o['routes-file']) rotas = readJson(String(o['routes-file']));
  else
    rotas = list(o.routes, ['GET /']).map((s) => {
      const m = unmsys(s).match(/^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\s+(.+)$/i);
      return m ? { method: m[1].toUpperCase(), path: m[2] } : { method: 'GET', path: unmsys(s) };
    });
  if (!Array.isArray(rotas) || !rotas.length || rotas.some((r) => !r || typeof r.path !== 'string')) {
    console.error('--routes-file invalido: precisa ser [{ "method": "GET", "path": "/x" }, ...]');
    process.exit(2);
  }
  rotas = rotas.map((r) => ({ ...r, method: (r.method || 'GET').toUpperCase(), path: r.path.startsWith('/') ? r.path : '/' + r.path }));
  const mut = rotas.filter((r) => !/^(GET|HEAD|OPTIONS)$/.test(r.method));
  if (mut.length && !o['allow-write']) {
    console.error(
      `Recusado: ${mut.map((r) => r.method + ' ' + r.path).join(', ')} altera dados e roda ${n}+ vezes. Use --allow-write (so contra banco de teste).`,
    );
    process.exit(2);
  }
  return { base, rotas, headers: headersFrom(o.header) };
}

export const pct = (arr, q) => {
  if (!arr.length) return null;
  const a = [...arr].sort((x, y) => x - y);
  return Math.round(a[Math.min(a.length - 1, Math.max(0, Math.ceil(q * a.length) - 1))] * 10) / 10;
};

// Requisicao HTTP com node:http (o fetch do Node recusa as "bad ports" do padrao Fetch:
// 5060, 5061, 6000, 6665-6669, 10080...). Devolve o corpo inteiro, ja descomprimido se veio gzip/br.
export function httpReq(base, r, { headers = {}, timeout = 10000, agent, maxBytes = 16 * 1024 * 1024 } = {}) {
  const U = new URL(base);
  const lib = U.protocol === 'https:' ? https : http;
  return new Promise((resolve) => {
    const t0 = performance.now();
    const body = r.body === undefined ? null : typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
    const h = { ...headers, ...(r.headers || {}) };
    if (body) {
      h['content-type'] ||= 'application/json';
      h['content-length'] = Buffer.byteLength(body);
    }
    const q = lib.request(
      {
        hostname: U.hostname,
        port: U.port || (U.protocol === 'https:' ? 443 : 80),
        path: (U.pathname.replace(/\/$/, '') || '') + r.path,
        method: r.method || 'GET',
        headers: h,
        agent,
        timeout,
      },
      (res) => {
        const parts = [];
        let tam = 0;
        res.on('data', (d) => {
          tam += d.length;
          if (tam <= maxBytes) parts.push(d);
        });
        res.on('end', () => {
          let buf = Buffer.concat(parts),
            erroDescomp = null;
          const enc = res.headers['content-encoding'];
          try {
            if (enc === 'gzip') buf = zlib.gunzipSync(buf);
            else if (enc === 'br') buf = zlib.brotliDecompressSync(buf);
            else if (enc === 'deflate') buf = zlib.inflateSync(buf);
          } catch (e) {
            erroDescomp = `corpo ${enc} invalido: ${e.code || e.message}`;
          }
          resolve({
            ms: performance.now() - t0,
            status: res.statusCode,
            headers: res.headers,
            text: buf.toString('utf8'),
            reusou: q.reusedSocket,
            http: res.httpVersion,
            bytesRede: tam,
            truncado: tam > maxBytes || undefined,
            erroDescomp,
          });
        });
        res.on('error', (e) => resolve({ ms: performance.now() - t0, erro: e.code || e.message }));
      },
    );
    q.on('timeout', () => q.destroy(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })));
    q.on('error', (e) => resolve({ ms: performance.now() - t0, erro: e.code === 'TIMEOUT' ? `timeout ${timeout} ms` : e.code || e.message }));
    if (body) q.write(body);
    q.end();
  });
}
