// Testes da banca-selo · design: check (a11y, tipografia, tokens, desempenho), shoot/compare e
// coerencia do node_modules vendorizado. Abre um Chromium/Chrome/Edge de verdade.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fixture, rodar, rodarAsync, SKILL } from './_helpers.mjs';

const BOA = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pagina boa</title><link rel="stylesheet" href="tokens.css" media="all" onload="0"></head>
<body><header><nav aria-label="principal"><a class="nav" href="#sobre">Sobre</a></nav></header>
<main><h1>Titulo principal</h1><p>Texto corrido com tamanho, contraste e entrelinha confortaveis para ler no celular sem esforco.</p>
<button type="button">Acao principal</button><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="1" height="1" alt=""></main></body></html>`;
const TOKENS = `:root{--texto:#111111;--fundo:#ffffff;--acao:#0b5cad;--esp:16px}
body{margin:0;padding:var(--esp);font:16px/1.6 system-ui,sans-serif;color:var(--texto);background:var(--fundo);max-width:60ch}
.nav,button{display:inline-flex;align-items:center;min-height:48px;min-width:48px;padding:0 var(--esp);font:inherit}
button{background:var(--acao);color:var(--fundo);border:0;border-radius:8px}
a{color:var(--acao)} :focus-visible{outline:3px solid var(--acao);outline-offset:2px}`;
const RUIM = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ruim</title>
<style>body{font:16px system-ui;margin:0}.f{color:#bbb;font-size:12px}a{display:inline-block;padding:1px}.w{width:900px}</style></head>
<body><main><h1>Ruim</h1><p class="f">Texto corrido pequeno demais e com contraste baixo, dificil de ler na tela do celular.</p><a href="#x">x</a><div class="w">largo</div></main></body></html>`;

const check = (f, argv) => rodar('check.mjs', [...argv, '--out', 'out/check.json'], { cwd: f.dir, json: 'out/check.json', timeout: 180000 });

test('check: pagina com problemas leva teto em acessibilidade, legibilidade e espacamento', { timeout: 180000 }, () => {
  const f = fixture({ 'ruim.html': RUIM, 'estilo.css': '.x{color:#ff0000}\n' });
  try {
    const { json } = check(f, ['--url', 'ruim.html', '--src', 'estilo.css', '--no-perf']);
    for (const k of ['acessibilidade', 'legibilidade-celular', 'espacamento', 'consistencia']) assert.equal(json.tetos[k], 6, k);
    assert.ok(json.motivos['legibilidade-celular'].some((m) => /< 14 px/.test(m)));
    assert.ok(json.motivos.acessibilidade.some((m) => /contraste/.test(m)));
  } finally {
    f.limpar();
  }
});

test('check: pagina boa nao leva teto nenhum', { timeout: 180000 }, () => {
  const f = fixture({ 'index.html': BOA, 'tokens.css': TOKENS });
  try {
    const { json, out } = check(f, ['--url', 'index.html', '--src', '.', '--no-perf']);
    assert.deepEqual(json.tetos, {}, out);
  } finally {
    f.limpar();
  }
});

// servidor de teste: JS sem compressao e sem cache, imagem sem width/height
let srv;
after(() => srv && srv.close());
function servir(rotas) {
  return new Promise((ok) => {
    srv = http
      .createServer((req, res) => {
        const r = rotas[req.url.split('?')[0]] || rotas['/'];
        res.writeHead(200, r.h);
        res.end(r.corpo);
      })
      .listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${srv.address().port}`));
  });
}

test('check: desempenho mede LCP/CLS/TBT no celular e acusa compressao, cache e imagem sem dimensao', { timeout: 180000 }, async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const base = await servir({
    '/': {
      h: { 'content-type': 'text/html', 'content-encoding': 'gzip', 'cache-control': 'no-cache' },
      corpo: zlib.gzipSync(
        BOA.replace(
          '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="1" height="1" alt="">',
          '<img src="/foto.png" alt="foto" style="width:100px"><script src="/app.js"></script>',
        ).replace('href="tokens.css" media="all" onload="0"', 'href="/tokens.css"'),
      ),
    },
    '/tokens.css': { h: { 'content-type': 'text/css', 'cache-control': 'max-age=60' }, corpo: TOKENS },
    '/app.js': { h: { 'content-type': 'text/javascript' }, corpo: `// ${'x'.repeat(5000)}\nwindow.ok = 1;` },
    '/foto.png': { h: { 'content-type': 'image/png', 'cache-control': 'max-age=60' }, corpo: png },
  });
  const f = fixture({});
  try {
    const { json, out } = await rodarAsync('check.mjs', ['--url', base, '--no-src', '--widths', '360', '--out', 'out/check.json'], {
      cwd: f.dir,
      json: 'out/check.json',
    });
    const d = json.desempenho[0];
    assert.ok(!d.erro, out);
    assert.ok(d.metricas.lcp > 0 && d.metricas.cls >= 0 && d.metricas.tbt >= 0);
    assert.match(d.condicoes, /rede 4G lenta/);
    const regras = json.suspeitas.map((s) => s.regra);
    for (const r of ['texto-sem-compressao', 'estatico-sem-cache', 'imagem-sem-width-height (CLS)', 'css-js-bloqueando-pintura'])
      assert.ok(regras.includes(r), `${r} em ${regras.join(', ')}`);
  } finally {
    f.limpar();
  }
});

test('shoot: captura nas larguras pedidas e o compare mede o que mudou', { timeout: 240000 }, () => {
  const f = fixture({ 'index.html': BOA, 'tokens.css': TOKENS });
  try {
    assert.equal(rodar('shoot.mjs', ['--url', 'index.html', '--label', 'before', '--widths', '360', '--no-dark'], { cwd: f.dir, timeout: 120000 }).code, 0);
    fs.writeFileSync(path.join(f.dir, 'tokens.css'), TOKENS.replace('--fundo:#ffffff', '--fundo:#ffe0e0'));
    rodar('shoot.mjs', ['--url', 'index.html', '--label', 'after', '--widths', '360', '--no-dark'], { cwd: f.dir, timeout: 120000 });
    assert.ok(fs.existsSync(path.join(f.dir, 'out/after/index-360.png')));
    assert.ok(fs.existsSync(path.join(f.dir, 'out/after/squint/index-360.png')), 'miniatura borrada');
    const c = rodar('shoot.mjs', ['--compare', 'out/before', 'out/after'], { cwd: f.dir, timeout: 120000 });
    const diff = JSON.parse(fs.readFileSync(path.join(f.dir, 'out/compare/diff.json'), 'utf8'));
    assert.ok(diff['index-360.png'].mudouPct > 20, c.out);
  } finally {
    f.limpar();
  }
});

test('node_modules vendorizado bate com package.json e package-lock.json', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SKILL, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(SKILL, 'package-lock.json'), 'utf8'));
  for (const [nome, ver] of Object.entries(pkg.dependencies)) {
    assert.match(ver, /^\d+\.\d+\.\d+$/, `${nome} com versao exata`);
    const meta = lock.packages[`node_modules/${nome}`];
    assert.equal(meta.version, ver);
    assert.match(meta.integrity, /^sha512-/);
    assert.ok(!meta.hasInstallScript, `${nome} sem script de install`);
    const v = JSON.parse(fs.readFileSync(path.join(SKILL, 'node_modules', nome, 'package.json'), 'utf8'));
    assert.equal(v.version, ver, `${nome} vendorizado`);
  }
});
