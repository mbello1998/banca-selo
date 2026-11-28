// Testes da banca-selo · auditoria: cada detector com um caso que deve pegar e um que nao deve.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fixture, rodar, fake, pathSoNode } from './_helpers.mjs';
import { gitignoreMatch, segredoNaLinha } from '../scripts/_lib.mjs';

const audit = (f, argv = [], opts = {}) => rodar('audit.mjs', argv, { cwd: f.dir, json: 'out/audit.json', ...opts });

test('segredo em .json, .md e *.env e pego; placeholder e env var nao', () => {
  const f = fixture({
    '.mcp.json': `{"env":{"GITHUB_TOKEN":"${fake.github()}"}}`,
    'docs/setup.md': `Use a chave ${fake.aws()} no deploy.`,
    'config.env': `TOKEN=${fake.github()}`,
    'ok.md': 'token: ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx (exemplo)',
    'app.js': 'const t = process.env.GITHUB_TOKEN;\n',
  });
  try {
    const { json } = audit(f);
    const at = json.segredos.map((s) => s.at.replace(/\\/g, '/'));
    assert.ok(
      at.some((a) => a.startsWith('.mcp.json')),
      'token no .mcp.json',
    );
    assert.ok(
      at.some((a) => a.startsWith('docs/setup.md')),
      'chave AWS no markdown',
    );
    assert.ok(at.includes('config.env'), 'arquivo *.env fora do gitignore');
    assert.ok(!at.some((a) => a.startsWith('ok.md') || a.startsWith('app.js')), 'placeholder e process.env nao contam');
    assert.equal(json.tetos.seguranca, 4);
  } finally {
    f.limpar();
  }
});

test('arquivo ignorado pelo git nao conta como segredo exposto', () => {
  const f = fixture(
    { '.gitignore': '.env\nsecrets/\n', '.env': `T=${fake.github()}`, 'secrets/k.json': `{"k":"${fake.github()}"}`, 'a.js': 'export const a = 1;\n' },
    { git: true, commits: [{}] },
  );
  try {
    const { json } = audit(f);
    assert.deepEqual(json.segredos, []);
  } finally {
    f.limpar();
  }
});

test('segredo apagado continua no historico do git e e acusado; node_modules do historico nao', () => {
  const f = fixture(
    {},
    {
      git: true,
      commits: [
        { 'cfg.js': `export const k = "${fake.github()}";\n`, 'node_modules/x/i.js': `const u = "${fake.urlComSenha()}";\n` },
        { 'cfg.js': 'export const k = process.env.K;\n', 'node_modules/x/i.js': null },
      ],
    },
  );
  try {
    const { json } = audit(f);
    assert.equal(json.segredos.length, 0, 'arquivo atual esta limpo');
    assert.equal(json.segredosHistorico.length, 1);
    assert.match(json.segredosHistorico[0].at, /^cfg\.js @ /);
    assert.equal(json.tetos.seguranca, 4);
  } finally {
    f.limpar();
  }
});

test('sql-montado-com-string: pega SQL interpolado, ignora hash.update/dict.update', () => {
  const f = fixture({
    'app.py': [
      'h.update(f"{a}:{b}")',
      'd.update(f"select {x}")',
      'cur.execute(f"SELECT * FROM users WHERE id={uid}")',
      'q = "UPDATE contas SET saldo=" + valor',
    ].join('\n'),
  });
  try {
    const { json } = audit(f);
    const sql = json.suspeitas.filter((s) => s.regra === 'sql-montado-com-string').map((s) => s.at.split(':').pop());
    assert.deepEqual(sql.sort(), ['3', '4']);
  } finally {
    f.limpar();
  }
});

test('novos detectores: segredo no log, JWT sem verificar, aleatorio para token', () => {
  const f = fixture({
    'srv.js': [
      'logger.info("login", { password });',
      'const dados = jwt.decode(token);',
      'const token = Math.random().toString(36);',
      'logger.info("ok", { usuario });',
    ].join('\n'),
  });
  try {
    const regras = audit(f).json.suspeitas.map((s) => s.regra);
    for (const r of ['log-de-segredo', 'jwt-sem-verificar', 'aleatorio-inseguro']) assert.ok(regras.includes(r), r);
    assert.equal(regras.filter((r) => r === 'log-de-segredo').length, 1);
  } finally {
    f.limpar();
  }
});

test('stack sem a ferramenta instalada vira nao-verificado com motivo (nao "sem teste")', () => {
  const f = fixture({ 'pom.xml': '<project/>', 'src/main/java/App.java': 'class App {}', 'src/test/java/AppTest.java': 'class AppTest {}' });
  try {
    const { json } = audit(f, [], { env: pathSoNode() });
    const t = json.etapas.find((e) => e.etapa === 'testes' && e.stack === 'jvm');
    assert.equal(t.status, 'nao-verificado');
    assert.match(t.nota, /mvn/);
    assert.match(json.motivos['cobertura-verificacao'][0], /existem mas nao rodaram/);
  } finally {
    f.limpar();
  }
});

test('monorepo: roda os testes de cada subprojeto, na pasta dele', () => {
  const f = fixture({
    'package.json': '{"name":"raiz","private":true}',
    'packages/a/package.json': JSON.stringify({ name: 'a', scripts: { test: "node -e \"require('fs').writeFileSync('rodou.txt','1')\"" } }),
    'packages/a/index.js': 'module.exports = 1;\n',
  });
  try {
    const { json } = audit(f, ['--no-cache']);
    const t = json.etapas.find((e) => e.etapa === 'testes' && /packages\/a/.test(e.stack));
    assert.equal(t.status, 'passou');
    assert.ok(fs.existsSync(path.join(f.dir, 'packages/a/rodou.txt')), 'rodou com cwd no subprojeto');
  } finally {
    f.limpar();
  }
});

test('--sem-executar nao roda o codigo do projeto e nao conta como limpo', () => {
  const f = fixture({
    'package.json': JSON.stringify({ name: 'x', scripts: { test: "node -e \"require('fs').writeFileSync('pwned.txt','1')\"" } }),
    'index.js': 'module.exports = 1;\n',
  });
  try {
    const { json } = audit(f, ['--sem-executar', '--no-cache']);
    assert.ok(!fs.existsSync(path.join(f.dir, 'pwned.txt')));
    assert.equal(json.tetos['cobertura-verificacao'], 6);
    assert.ok(json.naoVerificado.some((x) => /--sem-executar/.test(x)));
  } finally {
    f.limpar();
  }
});

test('teste falhando limita confiabilidade', () => {
  const f = fixture({ 'package.json': JSON.stringify({ name: 'x', scripts: { test: 'node -e "process.exit(1)"' } }), 'index.js': 'module.exports = 1;\n' });
  try {
    const { json } = audit(f, ['--no-cache']);
    assert.equal(json.tetos.confiabilidade, 6);
    assert.match(json.motivos.confiabilidade[0], /falhou/);
  } finally {
    f.limpar();
  }
});

test('link quebrado em qualquer .md (inclusive SKILL.md e references/)', () => {
  const f = fixture({
    'SKILL.md': '[ok](references/a.md) [quebrado](references/nao-existe.md) [web](https://x.com) `[codigo](nao.md)`',
    'references/a.md': '[volta](../SKILL.md)',
  });
  try {
    const { json } = audit(f);
    assert.deepEqual(
      json.linksQuebrados.map((l) => l.link),
      ['references/nao-existe.md'],
    );
  } finally {
    f.limpar();
  }
});

test('GitHub Actions: sem permissions e action em @main viram suspeita', () => {
  const f = fixture({ '.github/workflows/ci.yml': 'on: push\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@main\n' });
  try {
    const regras = audit(f).json.suspeitas.map((s) => s.regra);
    assert.ok(regras.includes('gha-permissoes-amplas'));
    assert.ok(regras.includes('gha-action-sem-pin'));
  } finally {
    f.limpar();
  }
});

test('gitignoreMatch: *, **, ancorado, pasta e negacao', () => {
  const gi = '*.pem\n/build\nlogs/\n!keep.pem\nsecrets/**/*.json\n';
  assert.ok(gitignoreMatch('certs/server.pem', gi));
  assert.ok(!gitignoreMatch('keep.pem', gi));
  assert.ok(gitignoreMatch('build/a.js', gi));
  assert.ok(!gitignoreMatch('src/build/a.js', gi), '/build e ancorado na raiz');
  assert.ok(gitignoreMatch('app/logs/x.txt', gi));
  assert.ok(gitignoreMatch('secrets/a/b/c.json', gi));
  assert.ok(!gitignoreMatch('src/app.js', gi));
});

test('segredoNaLinha: provedores conhecidos sim, exemplos nao', () => {
  assert.equal(segredoNaLinha(`k = "${fake.github()}"`), 'token-github');
  assert.equal(segredoNaLinha(`url = "${fake.slackHook()}"`), 'webhook-slack/discord');
  assert.equal(segredoNaLinha('api_key = "your-api-key-here"'), null);
  assert.equal(segredoNaLinha(`k = process.env.X || "${fake.github()}"`), null);
});

test('--arch e --deps entram nos tetos: ciclo limita arquitetura, sem lockfile limita supply-chain', () => {
  const f = fixture({ 'a.js': "import './b.js';\n", 'b.js': "import './a.js';\n", 'package.json': '{"name":"x","dependencies":{"y":"1.0.0"}}' });
  try {
    rodar('arch.mjs', [], { cwd: f.dir });
    rodar('deps.mjs', [], { cwd: f.dir });
    const { json, code } = audit(f, ['--arch', 'out/audit-arch.json', '--deps', 'out/audit-deps.json', '--skip', 'testes,tipos,lint,audit']);
    assert.equal(code, 1);
    assert.equal(json.tetos.arquitetura, 6);
    assert.equal(json.tetos['supply-chain'], 6);
    assert.equal(json.arch.ciclos, 1);
  } finally {
    f.limpar();
  }
});

test('arquivo ilegivel em --arch vira nao-verificado, nao laudo limpo', () => {
  const f = fixture({ 'a.js': 'export const a = 1;\n' });
  try {
    const { json } = audit(f, ['--arch', 'out/nao-existe.json', '--skip', 'testes']);
    assert.ok(json.naoVerificado.some((x) => /arquitetura: .*ilegivel/.test(x)));
  } finally {
    f.limpar();
  }
});

test('subprocess-sem-timeout: parentese aninhado antes do timeout nao e falso positivo', () => {
  const f = fixture({ 'r.js': "spawnSync('taskkill', ['/PID', String(pid)], { timeout: 10000 });\nspawnSync('git', ['status']);\n" });
  try {
    const at = audit(f)
      .json.suspeitas.filter((s) => s.regra === 'subprocess-sem-timeout')
      .map((s) => s.at.split(':').pop());
    assert.deepEqual(at, ['2']);
  } finally {
    f.limpar();
  }
});
