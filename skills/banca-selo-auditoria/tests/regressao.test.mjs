// Regressoes apontadas pelo avaliador independente (rodada 3): cada uma tem um caso que falhava antes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fixture, rodar, fake } from './_helpers.mjs';

const audit = (f, argv = [], opts = {}) => rodar('audit.mjs', argv, { cwd: f.dir, json: 'out/audit.json', ...opts });
const MARCA = 'import pathlib; pathlib.Path(__file__).with_name("PWNED").write_text("1")\n';

test('--sem-executar: json.py plantado no projeto nao roda (sonda do Python isolada)', () => {
  const f = fixture({ 'pyproject.toml': '[project]\nname = "x"\n', 'json.py': MARCA, 'importlib.py': MARCA, 'app.py': 'print(1)\n' });
  try {
    audit(f, ['--sem-executar', '--no-cache']);
    assert.ok(!fs.existsSync(path.join(f.dir, 'PWNED')), 'com --sem-executar');
    audit(f, ['--no-cache', '--skip', 'testes,tipos,lint,audit']);
    assert.ok(!fs.existsSync(path.join(f.dir, 'PWNED')), 'sem --sem-executar a sonda tambem roda isolada (-I, fora do projeto)');
  } finally {
    f.limpar();
  }
});

test('git: core.fsmonitor do repositorio auditado nao e executado', () => {
  const f = fixture({ 'a.js': 'export const a = 1;\n' }, { git: true, commits: [{}] });
  try {
    const node = process.execPath.replace(/\\/g, '/');
    fs.appendFileSync(path.join(f.dir, '.git/config'), `[core]\n\tfsmonitor = "${node}" -e "require('fs').writeFileSync('PWNED','1')"\n`);
    audit(f, ['--sem-executar']);
    assert.ok(!fs.existsSync(path.join(f.dir, 'PWNED')));
  } finally {
    f.limpar();
  }
});

test('segredo em bin/, env/ e build/ e pego; node_modules nao', () => {
  const f = fixture({
    'bin/deploy.sh': `TOKEN=${fake.github()}\n`,
    'env/prod.yml': `token: ${fake.github()}\n`,
    'build/cfg.js': `const k = "${fake.aws()}";\n`,
    'node_modules/x/k.js': `const k = "${fake.github()}";\n`,
  });
  try {
    const at = audit(f).json.segredos.map((s) => s.at.replace(/\\/g, '/').split(':')[0]);
    assert.deepEqual(at.sort(), ['bin/deploy.sh', 'build/cfg.js', 'env/prod.yml']);
  } finally {
    f.limpar();
  }
});

test('banca:ok nao esconde segredo (so suspeita)', () => {
  const f = fixture({ 'a.js': `const k = "${fake.github()}"; // banca:ok\neval(x); // banca:ok motivo\n`, 'b.md': `token ${fake.github()} banca:ok\n` });
  try {
    const { json } = audit(f);
    assert.equal(json.segredos.length, 2);
    assert.ok(!json.suspeitas.some((s) => s.regra === 'eval/exec'), 'suspeita continua silenciavel');
  } finally {
    f.limpar();
  }
});

test('stack terraform so com .tf de verdade; --out sem .json nao sobrescreve o JSON do arch', () => {
  const f = fixture({ 'notas.rtf': 'x', 'a.js': 'export const a = 1;\n' });
  try {
    assert.ok(!audit(f).json.stacks.includes('terraform'));
    rodar('arch.mjs', ['--out', 'out/arch'], { cwd: f.dir });
    assert.ok(JSON.parse(fs.readFileSync(path.join(f.dir, 'out/arch'), 'utf8')).totalArquivos >= 1);
    assert.match(fs.readFileSync(path.join(f.dir, 'out/arch.mmd'), 'utf8'), /^flowchart LR/);
  } finally {
    f.limpar();
  }
});

test('TEST_FILE unico: teste Java fica fora de gigantes e orfaos no arch', () => {
  const f = fixture({ 'src/test/java/FooTest.java': 'class FooTest {}\n'.repeat(1100) });
  try {
    const j = rodar('arch.mjs', [], { cwd: f.dir, json: 'out/audit-arch.json' }).json;
    assert.deepEqual(j.gigantes, []);
    assert.deepEqual(j.orfaos, []);
  } finally {
    f.limpar();
  }
});
