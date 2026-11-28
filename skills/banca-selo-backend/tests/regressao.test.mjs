// Regressoes apontadas pelo avaliador independente (rodada 3): cada uma tem um caso que falhava antes.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fixture, rodar, fake } from './_helpers.mjs';

// servidor publico: /saude e /usuarios/1 respondem igual com ou sem autenticacao
const SERVIDOR = `require('http').createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'application/json', 'x-content-type-options': 'nosniff' });
  res.end(JSON.stringify(req.url === '/saude' ? { ok: true } : { id: 1, nome: 'Ana' }));
}).listen(0, '127.0.0.1', function () { console.log('PORTA ' + this.address().port); });`;
const vivos = [];
after(() => vivos.forEach((p) => p.kill()));
function subir(dir) {
  fs.writeFileSync(path.join(dir, 'srv.cjs'), SERVIDOR);
  const p = spawn(process.execPath, ['srv.cjs'], { cwd: dir });
  vivos.push(p);
  return new Promise((ok, falha) => {
    p.stdout.on('data', (d) => {
      const m = String(d).match(/PORTA (\d+)/);
      if (m) ok({ url: `http://127.0.0.1:${m[1]}`, parar: () => p.kill() });
    });
    setTimeout(() => falha(new Error('servidor nao subiu')), 10000);
  });
}
const check = (f, argv) => rodar('check.mjs', argv, { cwd: f.dir, json: 'out/check-backend.json' });
const SO_VARREDURA = ['--skip', 'testes,tipos,lint,audit'];

test('check: codigo sem manifesto e sem teste nunca sai limpo', () => {
  const f = fixture({ 'app.py': 'def soma(a, b):\n    return a + b\n' });
  try {
    const { json, code } = check(f, ['--full', '--no-cache']);
    assert.equal(code, 1);
    assert.match(json.motivos.correcao[0], /nenhum teste/);
  } finally {
    f.limpar();
  }
});

test('check --full: segredo em bin/ e env/ e pego', () => {
  const f = fixture({ 'bin/deploy.sh': `TOKEN=${fake.github()}\n`, 'env/prod.yml': `token: ${fake.github()}\n` });
  try {
    assert.equal(check(f, ['--full', ...SO_VARREDURA]).json.segredos.length, 2);
  } finally {
    f.limpar();
  }
});

test('check --sem-executar: json.py plantado nao roda (sonda do Python isolada)', () => {
  const marca = 'import pathlib; pathlib.Path(__file__).with_name("PWNED").write_text("1")\n';
  const f = fixture({ 'requirements.txt': 'flask==3.0.3\n', 'json.py': marca, 'app.py': 'print(1)\n' });
  try {
    check(f, ['--full', '--sem-executar', '--no-cache']);
    assert.ok(!fs.existsSync(path.join(f.dir, 'PWNED')));
  } finally {
    f.limpar();
  }
});

test('probe: rota publica sem auth vira suspeita; rota em --protegidas vira teto; sem --header-b BOLA fica nao verificado', async () => {
  const f = fixture({});
  try {
    const s = await subir(f.dir);
    const comum = ['--url', s.url, '--routes', 'GET /saude,GET /usuarios/1', '--n', '2', '--header', 'Authorization: Bearer a'];
    rodar('probe.mjs', [...comum, '--label', 'before'], { cwd: f.dir });
    rodar('probe.mjs', [...comum, '--label', 'after', '--protegidas', 'GET /usuarios/1'], { cwd: f.dir });
    s.parar();
    rodar('probe.mjs', ['--compare', 'out/probe/before.json', 'out/probe/after.json'], { cwd: f.dir });
    const { json } = check(f, ['--full', '--probe', 'out/probe/compare.json', ...SO_VARREDURA]);
    assert.ok(
      json.motivos.seguranca.some((m) => /GET \/usuarios\/1/.test(m)),
      'rota protegida -> teto',
    );
    assert.ok(!json.motivos.seguranca.some((m) => /GET \/saude/.test(m)), 'rota publica nao vira teto');
    assert.ok(json.suspeitas.some((x) => x.at === 'GET /saude' && /responde-sem-autenticacao/.test(x.regra)));
    assert.ok(json.naoVerificado.some((x) => /BOLA/.test(x)));
  } finally {
    f.limpar();
  }
});

test('probe: todas as rotas sem resposta = contrato nao verificado (nunca "igual")', () => {
  const f = fixture({});
  try {
    const argv = ['--url', 'http://127.0.0.1:9', '--routes', 'GET /a,GET /b', '--n', '1', '--timeout', '500'];
    rodar('probe.mjs', [...argv, '--label', 'before'], { cwd: f.dir });
    rodar('probe.mjs', [...argv, '--label', 'after'], { cwd: f.dir });
    const c = rodar('probe.mjs', ['--compare', 'out/probe/before.json', 'out/probe/after.json'], { cwd: f.dir, json: 'out/probe/compare.json' });
    assert.equal(c.json.semResposta.length, 2);
    assert.equal(check(f, ['--full', '--probe', 'out/probe/compare.json', ...SO_VARREDURA]).json.tetos.contrato, 6);
  } finally {
    f.limpar();
  }
});

test('mutate: diario apontando para fora do projeto e ignorado', () => {
  const f = fixture({ 'package.json': '{"scripts":{"test":"node -e 0"}}' }, { git: true, commits: [{ 'x.js': 'export const a = 1;\n' }] });
  try {
    const fora = path.join(path.dirname(f.dir), `banca-fora-${Date.now()}.txt`);
    fs.mkdirSync(path.join(f.dir, 'out'), { recursive: true });
    const diario = { arquivo: fora, original: Buffer.from('X').toString('base64'), mutado: 'y' };
    fs.writeFileSync(path.join(f.dir, 'out/.mutacao-em-andamento.json'), JSON.stringify(diario));
    const r = rodar('mutate.mjs', [], { cwd: f.dir });
    assert.ok(!fs.existsSync(fora) && !fs.existsSync(fora + '.mutacao-original'));
    assert.match(r.out, /fora do projeto/);
  } finally {
    f.limpar();
  }
});
