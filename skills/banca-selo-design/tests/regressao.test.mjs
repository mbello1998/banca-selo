// Regressoes apontadas pelo avaliador independente (rodada 3): cada uma tem um caso que falhava antes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture, rodar } from './_helpers.mjs';

test('check: pagina sem conteudo pintado = LCP "nao medido" no naoCoberto (nunca "bom")', { timeout: 180000 }, () => {
  const f = fixture({ 'vazio.html': '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>v</title></head><body><main></main></body></html>' });
  try {
    const { json } = rodar('check.mjs', ['--url', 'vazio.html', '--no-src', '--widths', '1440', '--out', 'out/check.json'], {
      cwd: f.dir,
      json: 'out/check.json',
      timeout: 170000,
    });
    assert.equal(json.desempenho[0].faixas.lcp, 'nao-medido');
    assert.ok(json.naoCoberto.some((x) => /LCP/.test(x) && /nao medido/.test(x)));
  } finally {
    f.limpar();
  }
});

test('check: URL que nao abre sai com codigo 2 e mensagem curta (1 = so teto)', { timeout: 120000 }, () => {
  const f = fixture({});
  try {
    const r = rodar('check.mjs', ['--url', 'http://127.0.0.1:9', '--no-src', '--no-perf', '--widths', '360'], { cwd: f.dir, timeout: 110000 });
    assert.equal(r.code, 2, r.out);
    assert.ok(!/at .*\(file:/.test(r.out), 'sem stack trace cru');
  } finally {
    f.limpar();
  }
});

test('shoot: compare sem capturas iguais sai com codigo 2', { timeout: 60000 }, () => {
  const f = fixture({ 'out/before/a.png': 'x', 'out/after/b.png': 'y' });
  try {
    assert.equal(rodar('shoot.mjs', ['--compare', 'out/before', 'out/after'], { cwd: f.dir }).code, 2);
  } finally {
    f.limpar();
  }
});
