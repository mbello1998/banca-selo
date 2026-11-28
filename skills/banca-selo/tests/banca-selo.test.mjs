import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fixture, fake, rodar } from './_helpers.mjs';

test('triagem: detecta frontend puro, backend puro, fullstack e geral', () => {
  const fFront = fixture({ 'index.html': '<!doctype html><html><body><h1>Oi</h1></body></html>', 'style.css': 'body{color:#fff}' });
  const fBack = fixture({ 'package.json': '{"name":"api","dependencies":{"express":"^4.19.0"}}', 'server.js': 'const app = require("express")(); app.get("/health", () => {});' });
  const fFull = fixture({
    'package.json': '{"name":"app","dependencies":{"react":"^18.0.0","express":"^4.19.0"}}',
    'src/App.jsx': 'export default function App(){return <div style={{color:"#123456"}}>Oi</div>}',
    'server/api.js': 'app.get("/api/itens", (req, res) => res.json({ok:true}));',
  });
  const fGeral = fixture({ 'README.md': '# Doc\n', 'Dockerfile': 'FROM node:latest\n' });
  try {
    const rF = rodar('triagem.mjs', ['--json'], { cwd: fFront.dir });
    assert.equal(rF.code, 0);
    assert.equal(JSON.parse(rF.out).perfil, 'frontend');

    const rB = rodar('triagem.mjs', ['--json'], { cwd: fBack.dir });
    assert.equal(rB.code, 0);
    assert.equal(JSON.parse(rB.out).perfil, 'backend');

    const rM = rodar('triagem.mjs', ['--json'], { cwd: fFull.dir });
    assert.equal(rM.code, 0);
    assert.equal(JSON.parse(rM.out).perfil, 'fullstack');

    const rG = rodar('triagem.mjs', ['--json'], { cwd: fGeral.dir });
    assert.equal(rG.code, 0);
    assert.equal(JSON.parse(rG.out).perfil, 'geral');
  } finally {
    fFront.limpar();
    fBack.limpar();
    fFull.limpar();
    fGeral.limpar();
  }
});

test('triagem --pilar: gera grade conservadora (sem prometer 10) e lista pontos ruins', () => {
  const f = fixture({
    'package.json': '{"name":"api","dependencies":{"express":"^4.19.0"}}',
    'server.js': `const k = "${fake.github()}";\nconsole.log(k);\n`,
  });
  try {
    const r = rodar('triagem.mjs', ['--pilar', 'backend', '--json'], { cwd: f.dir });
    const j = JSON.parse(r.out);
    assert.equal(j.pilar, 'backend');
    assert.ok(j.pontosRuins.length >= 1);
    assert.ok(j.grade.length >= 3);
    assert.ok(j.grade.every((g) => g.alvo !== '10' && g.alvo !== 10));
    assert.ok(j.grade.some((g) => g.criterio === 'seguranca' && /4/.test(String(g.estimativa))));
  } finally {
    f.limpar();
  }
});

test('historico: salva snapshot, backup seguro (sem .env/node_modules) e compara o que entrou e saiu em GUIA.md', () => {
  const f = fixture(
    {
      '.env': `SECRET=${fake.aws()}\n`,
      'node_modules/x/index.js': 'module.exports = 1;\n',
      'src/app.js': 'export const ok = 1;\n',
      'out/r1.json': JSON.stringify({
        pilar: 'auditoria',
        grade: [
          { criterio: 'seguranca', estimativa: '4', alvo: '8' },
          { criterio: 'higiene-repo', estimativa: '6', alvo: '8' },
        ],
        pontosRuins: ['segredo: .env fora do .gitignore', 'docker: tag :latest'],
        tetos: { seguranca: 4, 'higiene-repo': 6 },
      }),
      'out/r2.json': JSON.stringify({
        pilar: 'auditoria',
        grade: [
          { criterio: 'seguranca', estimativa: '8', alvo: '8-9' },
          { criterio: 'higiene-repo', estimativa: '6', alvo: '8' },
        ],
        pontosRuins: ['docker: tag :latest', 'link quebrado em README.md'],
        tetos: { 'higiene-repo': 6 },
      }),
    },
    { git: true, commits: [{ 'src/app.js': 'export const ok = 0;\n' }] },
  );
  try {
    const r1 = rodar('historico.mjs', ['--in', 'out/r1.json', '--arquivos', 'src/app.js,.env'], { cwd: f.dir });
    assert.equal(r1.code, 0);
    const r2 = rodar('historico.mjs', ['--in', 'out/r2.json', '--arquivos', 'src/app.js,.env'], { cwd: f.dir });
    assert.equal(r2.code, 0);

    const guia = fs.readFileSync(path.join(f.dir, 'out/historico/GUIA.md'), 'utf8');
    assert.match(guia, /segredo: \.env fora do \.gitignore/);
    assert.match(guia, /link quebrado em README\.md/);
    assert.match(guia, /seguranca.*4.*8/);
    // backup nunca copia .env nem node_modules
    const snaps = fs.readdirSync(path.join(f.dir, 'out/historico')).filter((x) => !x.endsWith('.md'));
    assert.equal(snaps.length, 2);
    for (const s of snaps) {
      const bkp = path.join(f.dir, 'out/historico', s, 'backup');
    assert.ok(!fs.existsSync(path.join(bkp, '.env')));
      assert.ok(!fs.existsSync(path.join(bkp, 'node_modules')));
      assert.ok(fs.existsSync(path.join(bkp, 'src/app.js')));
    }
  } finally {
    f.limpar();
  }
});

test('regressao: .env ignorado pelo git nao vira falso positivo, monorepo e detectado e --pilar invalido sai com codigo 2', () => {
  const f = fixture(
    {
      '.gitignore': '.env\n',
      '.env': `TOKEN=${fake.github()}\n`,
      'apps/web/package.json': '{"name":"web","dependencies":{"react":"^18.0.0"}}',
      'apps/api/package.json': '{"name":"api","dependencies":{"express":"^4.19.0"}}',
    },
    { git: true, commits: [{ '.gitignore': '.env\n' }] },
  );
  try {
    const r = rodar('triagem.mjs', ['--pilar', 'auditoria', '--json'], { cwd: f.dir });
    assert.equal(r.code, 0);
    const j = JSON.parse(r.out);
    assert.equal(j.perfil, 'fullstack');
    assert.equal(j.contagens.envExposto, 0);
    assert.ok(!j.pontosRuins.some((x) => /\.env/.test(x)));

    const bad = rodar('triagem.mjs', ['--pilar', 'invalido'], { cwd: f.dir });
    assert.equal(bad.code, 2);
  } finally {
    f.limpar();
  }
});

test('regressao: historico normaliza audit.json nativo, omite segredo em diff.patch e bloqueia path traversal', () => {
  const f = fixture(
    {
      'src/a.js': 'export const a = 1;\n',
      'out/audit.json': JSON.stringify({
        escala: 'SMALL',
        tetos: { seguranca: 4 },
        motivos: { seguranca: ['segredo exposto'] },
        segredos: [{ at: 'src/a.js:1', regra: 'token-github' }],
      }),
    },
    { git: true, commits: [{ 'src/a.js': 'export const a = 0;\n' }] },
  );
  try {
    fs.writeFileSync(path.join(f.dir, 'src/a.js'), `export const k = "${fake.github()}";\n`);
    const r = rodar('historico.mjs', ['--in', 'out/audit.json', '--arquivos', '../fora.txt,src/a.js'], { cwd: f.dir });
    assert.equal(r.code, 0);
    const guia = fs.readFileSync(path.join(f.dir, 'out/historico/GUIA.md'), 'utf8');
    assert.match(guia, /seguranca.*<=4/);
    assert.match(guia, /token-github/);
    const snap = fs.readdirSync(path.join(f.dir, 'out/historico')).find((x) => !x.endsWith('.md'));
    const patch = fs.readFileSync(path.join(f.dir, 'out/historico', snap, 'backup/diff.patch'), 'utf8');
    assert.ok(!patch.includes('A1b2C3d4'));
    assert.match(patch, /linha omitida: contem segredo/);
  } finally {
    f.limpar();
  }
});
