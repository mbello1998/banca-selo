// Testes de arch.mjs (grafo multi-linguagem) e deps.mjs (cadeia de suprimentos).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture, rodar } from './_helpers.mjs';

const arch = (f) => rodar('arch.mjs', [], { cwd: f.dir, json: 'out/audit-arch.json' }).json;
const deps = (f) => rodar('deps.mjs', [], { cwd: f.dir, json: 'out/audit-deps.json' }).json;

test('arch: ciclo JS e detectado; sem ciclo nao', () => {
  const f = fixture({
    'a.js': "import { b } from './b.js';\nexport const a = 1;\n",
    'b.js': "import { a } from './a.js';\nexport const b = 2;\n",
    'c.js': "import { a } from './a.js';\n",
  });
  try {
    assert.equal(arch(f).ciclos.length, 1);
  } finally {
    f.limpar();
  }
});

test('arch: imports de Java, Ruby, Go, Rust e PHP viram arestas; C# fica declarado como nao mapeado', () => {
  const f = fixture({
    'java/src/main/java/com/x/A.java': 'package com.x;\nimport com.x.B;\nclass A {}\n',
    'java/src/main/java/com/x/B.java': 'package com.x;\nimport com.x.A;\nclass B {}\n',
    'rb/a.rb': "require_relative 'b'\n",
    'rb/b.rb': '# sem imports\n',
    'go/go.mod': 'module ex.com/app\n',
    'go/main.go': 'package main\nimport "ex.com/app/util"\nfunc main(){ _ = util.X }\n',
    'go/util/u.go': 'package util\nconst X = 1\n',
    'rs/src/main.rs': 'mod net;\nfn main(){}\n',
    'rs/src/net.rs': 'pub fn a(){}\n',
    'composer.json': '{"autoload":{"psr-4":{"App\\\\":"php/src/"}}}',
    'php/i.php': '<?php\nuse App\\Svc\\Mail;\n',
    'php/src/Svc/Mail.php': '<?php\nclass Mail {}\n',
    'cs/C.cs': 'using System; class C {}',
  });
  try {
    const j = arch(f);
    assert.equal(j.ciclos.length, 1, 'ciclo Java A <-> B');
    const deps = Object.fromEntries(j.topFanOut.map((x) => [x.arquivo, x.imports]));
    for (const k of ['rb/a.rb', 'go/main.go', 'rs/src/main.rs', 'php/i.php']) assert.equal(deps[k], 1, k);
    assert.deepEqual(j.grafoNaoCoberto, ['.cs (1 arquivo(s))']);
  } finally {
    f.limpar();
  }
});

test('deps: requirements.txt sem == conta como sem lockfile; tudo fixo nao', () => {
  const a = fixture({ 'requirements.txt': 'requests>=2\nflask\n' });
  const b = fixture({ 'requirements.txt': 'requests==2.32.3\nflask==3.0.3  # web\n' });
  try {
    assert.equal(deps(a).semLockfile.length, 1);
    assert.equal(deps(b).semLockfile.length, 0);
  } finally {
    a.limpar();
    b.limpar();
  }
});

test('deps: lockfile do workspace na raiz cobre os pacotes filhos; filho sem lockfile e sem workspace nao', () => {
  const f = fixture({
    'package.json': '{"private":true,"workspaces":["packages/*"]}',
    'package-lock.json': '{"lockfileVersion":3,"packages":{}}',
    'packages/a/package.json': '{"dependencies":{"left-pad":"1.3.0"}}',
    'outro/package.json': '{"dependencies":{"x":"*"}}',
  });
  try {
    const j = deps(f);
    assert.deepEqual(j.semLockfile, []);
    assert.equal(j.inseguras.length, 1, 'versao * no outro/package.json');
  } finally {
    f.limpar();
  }
});

test('deps: git sem commit fixo e script de postinstall aparecem', () => {
  const f = fixture({
    'package.json': JSON.stringify({ dependencies: { lib: 'github:dono/lib' }, scripts: { postinstall: 'node baixa.js' } }),
    'package-lock.json': '{"packages":{}}',
  });
  try {
    const j = deps(f);
    assert.equal(j.inseguras[0].motivo, 'versao solta ou origem mutavel/http');
    assert.equal(j.installScripts[0].hook, 'postinstall');
  } finally {
    f.limpar();
  }
});
