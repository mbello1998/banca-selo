// Testes da banca-selo · backend: check (varredura e tetos), probe (contrato + OWASP API),
// bench (notas medidas) e mutate (placar e diario seguro). Sobe servidores HTTP de verdade.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fixture, rodar, fake } from './_helpers.mjs';
import { hash } from '../scripts/_lib.mjs';

// ---------- servidor de teste ----------
// versao 1: { id:number, nome:string }; versao 2: id virou string (quebra de contrato).
// Falhas de proposito: /usuarios/1 ignora quem pede (BOLA) e nao exige auth; /erro vaza stack trace.
const SERVIDOR = `
const http = require('http');
const v = Number(process.argv[2] || 1);
http.createServer((req, res) => {
  const j = (s, o, h = {}) => { res.writeHead(s, { 'content-type': 'application/json', 'x-powered-by': 'Express', ...h }); res.end(JSON.stringify(o)); };
  if (req.url === '/saude') return j(200, { ok: true }, { 'x-content-type-options': 'nosniff' });
  if (req.url === '/usuarios/1') return j(200, { id: v === 1 ? 1 : '1', nome: 'Ana' });
  if (req.url === '/erro') { res.writeHead(500, { 'content-type': 'text/plain' }); return res.end('Error: x\\n    at handler (/app/src/rotas.js:10:5)'); }
  j(200, { erro: 'nao achei' });
}).listen(0, '127.0.0.1', function () { console.log('PORTA ' + this.address().port); });
`;
const vivos = [];
after(() => vivos.forEach((p) => p.kill()));
function subir(versao, dir) {
  fs.writeFileSync(path.join(dir, 'srv.cjs'), SERVIDOR);
  const p = spawn(process.execPath, ['srv.cjs', String(versao)], { cwd: dir });
  vivos.push(p);
  return new Promise((ok, falha) => {
    p.stdout.on('data', (d) => {
      const m = String(d).match(/PORTA (\d+)/);
      if (m) ok({ url: `http://127.0.0.1:${m[1]}`, parar: () => p.kill() });
    });
    setTimeout(() => falha(new Error('servidor nao subiu')), 10000);
  });
}

test('probe: quebra de contrato, erro com status 200 e sondas OWASP (sem auth, BOLA, stack trace)', async () => {
  const f = fixture({});
  try {
    const rotas = 'GET /saude,GET /usuarios/1,GET /erro,GET /qualquer';
    const auth = ['--header', 'Authorization: Bearer a', '--header-b', 'Authorization: Bearer b'];
    const s1 = await subir(1, f.dir);
    assert.equal(rodar('probe.mjs', ['--url', s1.url, '--routes', rotas, '--n', '3', '--label', 'before', ...auth], { cwd: f.dir }).code, 0);
    s1.parar();
    const s2 = await subir(2, f.dir);
    rodar('probe.mjs', ['--url', s2.url, '--routes', rotas, '--n', '3', '--label', 'after', ...auth], { cwd: f.dir });
    s2.parar();
    const c = rodar('probe.mjs', ['--compare', 'out/probe/before.json', 'out/probe/after.json'], { cwd: f.dir, json: 'out/probe/compare.json' });
    assert.equal(c.code, 1, 'quebra sai com 1');
    const r = c.json.rotas.find((x) => x.rota === 'GET /usuarios/1');
    assert.ok(r.quebra.some((q) => /tipo mudou: \$\.id number -> string/.test(q)));
    const tipos = c.json.defeitos.map((d) => `${d.tipo} ${d.rota}`);
    for (const t of [
      'responde-sem-autenticacao GET /usuarios/1',
      'outra-identidade-le-o-mesmo-objeto GET /usuarios/1',
      'stack-trace-na-resposta GET /erro',
      'erro-com-status-200 GET /qualquer',
      'cabecalho-revela-tecnologia GET /usuarios/1',
    ])
      assert.ok(tipos.includes(t), t);
    assert.ok(!tipos.includes('sem-x-content-type-options GET /saude'), 'nosniff presente nao acusa');
    assert.ok(
      tipos.some((t) => t.startsWith('rota-inexistente-nao-da-404')),
      'rota inexistente deu 200',
    );
  } finally {
    f.limpar();
  }
});

test('probe: travas de seguranca (escrita e URL remota) recusam com codigo 2', () => {
  const f = fixture({});
  try {
    assert.equal(rodar('probe.mjs', ['--url', 'http://127.0.0.1:9', '--routes', 'POST /x'], { cwd: f.dir }).code, 2);
    assert.equal(rodar('probe.mjs', ['--url', 'https://exemplo.com.br', '--routes', 'GET /'], { cwd: f.dir }).code, 2);
  } finally {
    f.limpar();
  }
});

test('bench: mede e da nota de desempenho e conectividade; check usa a nota como teto', async () => {
  const f = fixture({});
  try {
    const s = await subir(1, f.dir);
    const b = rodar(
      'bench.mjs',
      ['--url', s.url, '--routes', 'GET /saude', '--c', '1,4', '--duration', '1', '--rounds', '1', '--max-req', '60', '--label', 'after'],
      { cwd: f.dir, json: 'out/bench/after.json', timeout: 60000 },
    );
    s.parar();
    assert.ok(b.json && b.json.notas.desempenho.nota >= 1, b.out);
    assert.ok(b.json.notas['conectividade-recursos'].nota >= 1);
    assert.equal(b.json.notas.console.nota, null, 'sem --log, console nao medido (nunca "limpo")');
    const c = rodar('check.mjs', ['--full', '--bench', 'out/bench/after.json', '--skip', 'testes,tipos,lint,audit'], {
      cwd: f.dir,
      json: 'out/check-backend.json',
    });
    assert.ok(c.json.naoVerificado.some((x) => /console/.test(x)));
  } finally {
    f.limpar();
  }
});

test('check: segredo em .json no diff, --sem-executar nao roda o projeto, SQL sem falso positivo', () => {
  const f = fixture(
    { 'package.json': JSON.stringify({ name: 'x', scripts: { test: "node -e \"require('fs').writeFileSync('pwned.txt','1')\"" } }) },
    { git: true, commits: [{ 'a.js': 'export const a = 1;\n' }] },
  );
  try {
    fs.writeFileSync(path.join(f.dir, 'config.json'), `{"token":"${fake.github()}"}`);
    fs.writeFileSync(path.join(f.dir, 'b.py'), 'h.update(f"{a}:{b}")\ncur.execute(f"SELECT * FROM t WHERE id={i}")\n');
    const { json } = rodar('check.mjs', ['--sem-executar', '--no-cache'], { cwd: f.dir, json: 'out/check-backend.json' });
    assert.ok(json.segredos.some((s) => s.at.startsWith('config.json')));
    assert.equal(json.tetos.seguranca, 4);
    assert.ok(!fs.existsSync(path.join(f.dir, 'pwned.txt')));
    assert.match(json.motivos.correcao[0], /nao executados/);
    assert.deepEqual(
      json.suspeitas.filter((s) => s.regra === 'sql-montado-com-string').map((s) => s.at.replace(/\\/g, '/')),
      ['b.py:2'],
    );
  } finally {
    f.limpar();
  }
});

test('mutate: mutante pego pelo teste conta como morto e o arquivo volta byte a byte', () => {
  const regra = 'export const maior = (idade) => idade >= 18;\n';
  const f = fixture(
    {
      'package.json': JSON.stringify({ name: 'm', type: 'module', scripts: { test: 'node --test' } }),
      'regra.test.js':
        "import { test } from 'node:test'; import a from 'node:assert'; import { maior } from './regra.js';\ntest('x', () => { a.equal(maior(18), true); a.equal(maior(17), false); });\n",
    },
    { git: true, commits: [{ 'regra.js': 'export const maior = () => true;\n' }] },
  );
  try {
    fs.writeFileSync(path.join(f.dir, 'regra.js'), regra);
    const { json } = rodar('mutate.mjs', ['--max', '3'], { cwd: f.dir, json: 'out/mutacao.json', timeout: 120000 });
    assert.ok(json.total >= 1);
    assert.equal(json.placar, 100);
    assert.equal(fs.readFileSync(path.join(f.dir, 'regra.js'), 'utf8'), regra);
  } finally {
    f.limpar();
  }
});

test('mutate: diario de execucao que caiu nao sobrescreve edicao feita depois', () => {
  const f = fixture({ 'package.json': '{"scripts":{"test":"node -e 0"}}' }, { git: true, commits: [{ 'x.js': 'export const a = 1;\n' }] });
  try {
    const arq = path.join(f.dir, 'x.js');
    fs.mkdirSync(path.join(f.dir, 'out'), { recursive: true });
    fs.writeFileSync(
      path.join(f.dir, 'out/.mutacao-em-andamento.json'),
      JSON.stringify({ arquivo: 'x.js', original: Buffer.from('ORIGINAL\n').toString('base64'), mutado: hash(Buffer.from('MUTADO\n')) }),
    );
    fs.writeFileSync(arq, 'EDITADO PELO USUARIO\n');
    rodar('mutate.mjs', [], { cwd: f.dir });
    assert.equal(fs.readFileSync(arq, 'utf8'), 'EDITADO PELO USUARIO\n');
    assert.equal(fs.readFileSync(arq + '.mutacao-original', 'utf8'), 'ORIGINAL\n');
    // caso normal: arquivo ainda mutado -> restaura
    fs.writeFileSync(
      path.join(f.dir, 'out/.mutacao-em-andamento.json'),
      JSON.stringify({ arquivo: 'x.js', original: Buffer.from('ORIGINAL\n').toString('base64'), mutado: hash(Buffer.from('MUTADO\n')) }),
    );
    fs.writeFileSync(arq, 'MUTADO\n');
    rodar('mutate.mjs', [], { cwd: f.dir });
    assert.equal(fs.readFileSync(arq, 'utf8'), 'ORIGINAL\n');
  } finally {
    f.limpar();
  }
});
