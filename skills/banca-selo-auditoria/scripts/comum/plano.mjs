// banca:copia-sincronizada — etapas do projeto (testes, tipos, lint, audit) por pasta e execucao em paralelo.
// Origem: banca-selo-auditoria/scripts/comum/plano.mjs. Edite la e rode `node tools/sync-comum.mjs`
// (tests/comum.test.mjs confere que a copia da banca-selo-backend esta igual).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WIN, exists, readJson, readText, mkdir, tail, run, runAsync, has, hash } from './processo.mjs';
import { walk, fingerprint } from './arquivos.mjs';

// ---------- etapas do projeto (testes, tipos, lint, audit), por pasta ----------
// Raiz + subprojetos de monorepo. So roda o que o projeto ja tem configurado; nada e instalado.
// Cada etapa: c = null (nao-configurado), { falta } (nao-verificado: existe mas falta ferramenta) ou comando.
const MANIFESTO =
  /^(package\.json|pyproject\.toml|requirements\.txt|setup\.py|Pipfile|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?|composer\.json|Gemfile|Package\.swift|CMakeLists\.txt|[^\\/]+\.(csproj|sln|fsproj))$/i;
export function pastasDeProjeto({ maxProf = 3, max = 12 } = {}) {
  const set = new Set(['.']);
  for (const f of walk(['.'])) {
    if (!MANIFESTO.test(path.basename(f))) continue;
    const d = path.dirname(f);
    if (d.split(/[\\/]/).length <= maxProf) set.add(d);
  }
  const prof = (x) => (x === '.' ? 0 : x.split(/[\\/]/).length);
  return [...set].sort((a, b) => prof(a) - prof(b) || a.localeCompare(b)).slice(0, max + 1);
}

// semExecutar: nada do projeto roda (nem a sonda do Python, nem audit que builda/carrega o projeto).
export function planoDoProjeto({ pastas = ['.'], noCache = false, cacheDir = 'out/.cache', semExecutar = false } = {}) {
  // interpretador Python: descoberto uma vez
  let py = null,
    pyMods = {};
  const precisaPy = pastas.some((d) => ['pyproject.toml', 'requirements.txt', 'setup.py', 'Pipfile', 'setup.cfg'].some((f) => exists(path.join(d, f))));
  if (precisaPy && !semExecutar) {
    // -I (modo isolado) + cwd fora do projeto: um json.py/importlib.py plantado no projeto NAO e importado
    const SONDA = 'import importlib.util as u,json;print(json.dumps({m:bool(u.find_spec(m)) for m in ["pytest","mypy","ruff","flake8"]}))';
    for (const c of ['python', 'python3', 'py']) {
      if (!has(c)) continue;
      const r = run(c, ['-I', '-c', SONDA], { cwd: os.tmpdir() });
      if (r.code !== 0) continue;
      const j = (() => {
        try {
          return JSON.parse(r.out.trim().split(/\r?\n/).pop());
        } catch {
          return null;
        }
      })();
      if (j) {
        pyMods = j;
        py = c;
        break;
      }
    }
  }

  function cached(lockfile, c) {
    if (!c || noCache || !lockfile || !exists(lockfile)) return c;
    const f = path.join(cacheDir, `audit-${hash(c.label + readText(lockfile))}.json`);
    const hit = readJson(f);
    if (hit && Date.now() - hit.t < 864e5) return { ...c, cache: hit };
    return { ...c, salvarCache: f };
  }
  const falta = (motivo) => ({ falta: motivo });

  const raiz = { pkg: readJson('package.json'), cargo: readText('Cargo.toml'), pom: readText('pom.xml') };
  const raizWorkspace = {
    node: !!(raiz.pkg && raiz.pkg.workspaces) || exists('pnpm-workspace.yaml'),
    rust: /^\s*\[workspace\]/m.test(raiz.cargo),
    maven: /<modules>/.test(raiz.pom),
    gradle: exists('settings.gradle') || exists('settings.gradle.kts'),
    dotnet: fs.readdirSync('.').some((f) => /\.sln$/i.test(f)),
  };

  const stacks = new Set();
  const plano = [];
  function planejar(dir) {
    const P = (f) => path.join(dir, f),
      ex = (f) => exists(P(f));
    const sub = dir !== '.';
    const pre = sub ? `${dir.replace(/\\/g, '/')}: ` : '';
    const etapa = (nome, stack, c) => {
      stacks.add(stack);
      plano.push({
        etapa: nome,
        stack: sub ? `${stack} @ ${dir.replace(/\\/g, '/')}` : stack,
        c: c && !c.falta ? { ...c, label: pre + c.label, cwd: dir } : c,
      });
    };

    // Node
    const pkg = readJson(P('package.json'));
    if (pkg && !(sub && raizWorkspace.node)) {
      const lockDe = (f) => [P(f), f].find(exists);
      const pm = lockDe('pnpm-lock.yaml') ? 'pnpm' : lockDe('yarn.lock') ? 'yarn' : lockDe('bun.lockb') || lockDe('bun.lock') ? 'bun' : 'npm';
      const s = pkg.scripts || {};
      const script = (names) => {
        const n = names.find((k) => s[k] && !/no test specified/.test(s[k]));
        return n ? { cmd: pm, args: ['run', n], label: `${pm} run ${n}` } : null;
      };
      etapa('testes', 'node', script(['test', 'test:unit', 'tests']));
      const tsc =
        script(['typecheck', 'type-check', 'check-types', 'tsc', 'types']) ||
        (ex('node_modules/typescript') ? { cmd: 'npx', args: ['--no-install', 'tsc', '--noEmit'], label: 'npx tsc --noEmit' } : null);
      if (ex('tsconfig.json') || script(['typecheck', 'type-check', 'check-types'])) etapa('tipos', 'node', tsc);
      etapa('lint', 'node', script(['lint', 'lint:check', 'eslint']));
      const temDeps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies }).length > 0;
      const lock = [P('package-lock.json'), P('npm-shrinkwrap.json')].find(exists);
      const npmJson = (out) => {
        try {
          return JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
        } catch {
          return null;
        }
      };
      if (temDeps)
        etapa(
          'audit',
          'node',
          pm === 'npm' && lock
            ? cached(lock, {
                cmd: 'npm',
                args: ['audit', '--json', '--audit-level=high'],
                label: 'npm audit',
                interpret: (r) => {
                  const j = npmJson(r.out);
                  if (!j || j.error) return 'nao-verificado';
                  const v = (j.metadata && j.metadata.vulnerabilities) || {};
                  return (v.high || 0) + (v.critical || 0) > 0 ? 'falhou' : 'passou';
                },
                extra: (r) => {
                  const j = npmJson(r.out);
                  return j && j.metadata && j.metadata.vulnerabilities;
                },
              })
            : pm !== 'npm'
              ? falta(`audit de ${pm} nao automatizado (rode ${pm} audit)`)
              : null,
        );
    }

    // Python
    const pyproject = readText(P('pyproject.toml')),
      setupCfg = readText(P('setup.cfg')),
      toxIni = readText(P('tox.ini'));
    if (['pyproject.toml', 'requirements.txt', 'setup.py', 'Pipfile', 'setup.cfg'].some(ex)) {
      const base = ['-m', 'pytest', '-q', '--maxfail=5', '-p', 'no:cacheprovider', '--no-header'];
      let t = null;
      if (!py) t = falta('python nao encontrado no PATH');
      else if (!pyMods.pytest) t = fs.readdirSync(dir).some((f) => /^tests?$/.test(f)) ? falta('pytest nao instalado') : null;
      else if (ex('pytest.ini') || /\[tool\.pytest/.test(pyproject) || /\[tool:pytest\]/.test(setupCfg) || /\[pytest\]/.test(toxIni))
        t = { cmd: py, args: base, label: 'pytest (config do projeto)' };
      else {
        const d = ['tests', 'test'].find((x) => ex(x) && fs.statSync(P(x)).isDirectory());
        const soltos = fs.readdirSync(dir).filter((f) => /^test_.*\.py$|_test\.py$/.test(f)).length;
        if (d)
          t = { cmd: py, args: [...base, d], label: `pytest ${d}`, nota: soltos ? `${soltos} test_*.py na raiz fora (sem pytest.ini/testpaths)` : undefined };
        else if (soltos) t = { cmd: py, args: base, label: 'pytest' };
      }
      etapa('testes', 'python', t);
      const mypyCfg = /\[tool\.mypy\]/.test(pyproject) || ex('mypy.ini') || /\[mypy\]/.test(setupCfg);
      etapa(
        'tipos',
        'python',
        mypyCfg && py && pyMods.mypy
          ? { cmd: py, args: ['-m', 'mypy', '.'], label: 'mypy .' }
          : /\[tool\.pyright\]/.test(pyproject) || ex('pyrightconfig.json')
            ? has('pyright')
              ? { cmd: 'pyright', args: [], label: 'pyright' }
              : falta('pyright configurado mas nao instalado')
            : null,
      );
      const ruffCfg = /\[tool\.ruff/.test(pyproject) || ex('ruff.toml') || ex('.ruff.toml');
      etapa(
        'lint',
        'python',
        ruffCfg && py && pyMods.ruff
          ? { cmd: py, args: ['-m', 'ruff', 'check', '.'], label: 'ruff check .' }
          : (ex('.flake8') || /\[flake8\]/.test(setupCfg + toxIni)) && py && pyMods.flake8
            ? { cmd: py, args: ['-m', 'flake8'], label: 'flake8' }
            : null,
      );
      const lockPy = ['requirements.txt', 'poetry.lock', 'Pipfile.lock', 'uv.lock'].map(P).find(exists);
      // pip-audit resolve e pode buildar pacotes (setup.py de terceiros roda): executaCodigo
      etapa(
        'audit',
        'python',
        has('pip-audit')
          ? cached(lockPy, {
              cmd: 'pip-audit',
              args: ex('requirements.txt') ? ['-r', 'requirements.txt'] : [],
              label: 'pip-audit',
              executaCodigo: true,
              interpret: (r, s) => (/ConnectionError|Max retries|Name or service not known|getaddrinfo|Failed to resolve/i.test(r.out) ? 'nao-verificado' : s),
            })
          : falta('pip-audit nao instalado'),
      );
    }

    // Go
    if (ex('go.mod')) {
      const go = has('go');
      etapa('testes', 'go', go ? { cmd: 'go', args: ['test', './...'], label: 'go test ./...' } : falta('go nao encontrado no PATH'));
      etapa('tipos', 'go', go ? { cmd: 'go', args: ['vet', './...'], label: 'go vet ./...' } : null);
      etapa('lint', 'go', has('golangci-lint') ? { cmd: 'golangci-lint', args: ['run'], label: 'golangci-lint run' } : null);
      etapa(
        'audit',
        'go',
        has('govulncheck')
          ? cached(P('go.sum'), { cmd: 'govulncheck', args: ['./...'], label: 'govulncheck ./...', executaCodigo: true })
          : falta('govulncheck nao instalado'),
      );
    }
    // Rust
    if (ex('Cargo.toml') && !(sub && raizWorkspace.rust)) {
      const cargo = has('cargo');
      etapa('testes', 'rust', cargo ? { cmd: 'cargo', args: ['test', '--quiet'], label: 'cargo test' } : falta('cargo nao encontrado no PATH'));
      etapa('tipos', 'rust', cargo ? { cmd: 'cargo', args: ['check', '--quiet'], label: 'cargo check' } : null);
      etapa('lint', 'rust', cargo && has('cargo-clippy') ? { cmd: 'cargo', args: ['clippy', '--quiet', '--', '-D', 'warnings'], label: 'cargo clippy' } : null);
      etapa(
        'audit',
        'rust',
        has('cargo-audit') ? cached(P('Cargo.lock'), { cmd: 'cargo', args: ['audit'], label: 'cargo audit' }) : falta('cargo-audit nao instalado'),
      );
    }
    // JVM (Maven / Gradle)
    if (ex('pom.xml') && !(sub && raizWorkspace.maven)) {
      const w = ex('mvnw') ? (WIN ? 'mvnw.cmd' : './mvnw') : has('mvn') ? 'mvn' : null;
      etapa('testes', 'jvm', w ? { cmd: w, args: ['-q', '-B', 'test'], label: `${w} test` } : falta('mvn/mvnw nao encontrado'));
    } else if ((ex('build.gradle') || ex('build.gradle.kts')) && !(sub && raizWorkspace.gradle)) {
      const w = ex('gradlew') ? (WIN ? 'gradlew.bat' : './gradlew') : has('gradle') ? 'gradle' : null;
      etapa('testes', 'jvm', w ? { cmd: w, args: ['test', '-q'], label: `${w} test` } : falta('gradle/gradlew nao encontrado'));
    }
    // .NET
    const dotnetProj = fs.readdirSync(dir).some((f) => /\.(sln|csproj|fsproj)$/i.test(f));
    if (dotnetProj && !(sub && raizWorkspace.dotnet)) {
      etapa(
        'testes',
        'dotnet',
        has('dotnet') ? { cmd: 'dotnet', args: ['test', '--nologo', '--verbosity', 'quiet'], label: 'dotnet test' } : falta('dotnet nao encontrado no PATH'),
      );
      // `dotnet list package` faz restore: o MSBuild roda os targets do projeto (executaCodigo)
      if (has('dotnet'))
        etapa('audit', 'dotnet', {
          cmd: 'dotnet',
          args: ['list', 'package', '--vulnerable', '--include-transitive'],
          label: 'dotnet list package --vulnerable',
          executaCodigo: true,
          interpret: (r, s) => (/has the following vulnerable packages/i.test(r.out) ? 'falhou' : s),
        });
    }
    // PHP
    const composer = readJson(P('composer.json'));
    if (composer) {
      const php = has('php'),
        comp = has('composer');
      const t =
        composer.scripts && composer.scripts.test
          ? comp
            ? { cmd: 'composer', args: ['test'], label: 'composer test' }
            : falta('composer nao encontrado')
          : ex('vendor/bin/phpunit')
            ? php
              ? { cmd: 'php', args: ['vendor/bin/phpunit'], label: 'phpunit' }
              : falta('php nao encontrado')
            : ex('phpunit.xml') || ex('phpunit.xml.dist')
              ? falta('phpunit configurado mas vendor/ ausente (composer install)')
              : null;
      etapa('testes', 'php', t);
      if (ex('vendor/bin/phpstan') && php) etapa('tipos', 'php', { cmd: 'php', args: ['vendor/bin/phpstan', 'analyse', '--no-progress'], label: 'phpstan' });
      etapa(
        'audit',
        'php',
        comp && ex('composer.lock')
          ? cached(P('composer.lock'), { cmd: 'composer', args: ['audit', '--no-interaction', '--no-plugins', '--no-scripts'], label: 'composer audit' })
          : ex('composer.lock')
            ? falta('composer nao encontrado')
            : null,
      );
    }
    // Ruby
    if (ex('Gemfile')) {
      const b = has('bundle');
      const t = !b
        ? falta('bundle nao encontrado')
        : ex('spec')
          ? { cmd: 'bundle', args: ['exec', 'rspec'], label: 'bundle exec rspec' }
          : ex('test') && ex('Rakefile')
            ? { cmd: 'bundle', args: ['exec', 'rake', 'test'], label: 'bundle exec rake test' }
            : null;
      etapa('testes', 'ruby', t);
      if (b && ex('.rubocop.yml')) etapa('lint', 'ruby', { cmd: 'bundle', args: ['exec', 'rubocop'], label: 'rubocop' });
      etapa(
        'audit',
        'ruby',
        has('bundle-audit')
          ? cached(P('Gemfile.lock'), { cmd: 'bundle-audit', args: ['check'], label: 'bundle-audit check' })
          : falta('bundle-audit nao instalado'),
      );
    }
    // Swift
    if (ex('Package.swift'))
      etapa('testes', 'swift', has('swift') ? { cmd: 'swift', args: ['test'], label: 'swift test' } : falta('swift nao encontrado no PATH'));
    // C/C++ (CMake com CTest ja configurado em build/)
    if (ex('CMakeLists.txt')) {
      etapa(
        'testes',
        'c/c++',
        ex('build/CTestTestfile.cmake')
          ? has('ctest')
            ? { cmd: 'ctest', args: ['--test-dir', 'build', '--output-on-failure'], label: 'ctest' }
            : falta('ctest nao encontrado')
          : /enable_testing|add_test/.test(readText(P('CMakeLists.txt')))
            ? falta('CTest configurado, mas sem build/ (cmake -B build && cmake --build build)')
            : null,
      );
    }
  }
  pastas.forEach(planejar);
  return { plano, stacks: [...stacks] };
}

// Roda o plano em paralelo (Go/Rust/.NET/JVM compilam na mesma pasta de build: 1 por vez).
// Cache de 24 h: audit pela hash do lockfile; testes/tipos/lint pela impressao digital do codigo.
export async function rodarPlano(plano, opcoes = {}) {
  const { skip = new Set(), noCache = false, cacheDir = 'out/.cache', timeout = 300000, jobs = 3, roots = ['.'], semExecutar = false } = opcoes;
  const paralelo = plano.some((p) => /^(rust|go|dotnet|jvm)/.test(p.stack)) ? 1 : jobs;
  async function rodar({ etapa: nome, stack, c: c0 }) {
    let c = c0;
    if (skip.has(nome)) return { etapa: nome, stack, comando: c && c.label ? c.label : null, status: 'pulado' };
    if (!c) return { etapa: nome, stack, comando: null, status: 'nao-configurado' };
    if (c.falta) return { etapa: nome, stack, comando: null, status: 'nao-verificado', nota: c.falta };
    if (semExecutar && c.executaCodigo)
      return { etapa: nome, stack, comando: c.label, status: 'pulado', nota: '--sem-executar: esta ferramenta carrega/builda o projeto' };
    if (!c.cache && !noCache && nome !== 'audit') {
      const fp = (rodar.fp ||= fingerprint(roots));
      const f = path.join(cacheDir, `etapa-${hash(fp + stack + c.label)}.json`);
      const hit = readJson(f);
      if (hit && Date.now() - hit.t < 864e5) c = { ...c, cache: hit };
      else c = { ...c, salvarCache: f };
    }
    if (c.cache) {
      console.error(`  ${nome} (${stack}): ${c.label} ... ${c.cache.status} (cache)`);
      return { etapa: nome, stack, comando: c.label, status: c.cache.status, cache: true, extra: c.cache.extra, saida: c.cache.saida, nota: c.nota };
    }
    const r = await runAsync(c.cmd, c.args, { timeout, cwd: c.cwd });
    let status = r.code === 0 ? 'passou' : 'falhou';
    if (r.naoAchou && !r.timeout) status = 'nao-configurado';
    if (c.interpret && !r.timeout) status = c.interpret(r, status);
    if (/pytest/.test(c.label) && r.code === 5) status = 'nao-configurado'; // nenhum teste coletado
    const res = {
      etapa: nome,
      stack,
      comando: c.label,
      status,
      ms: r.ms,
      timeout: r.timeout || undefined,
      saida: status === 'passou' ? undefined : tail(r.out),
      extra: c.extra && c.extra(r),
      nota: c.nota,
    };
    console.error(`  ${nome} (${stack}): ${c.label} ... ${status}${r.timeout ? ` (estourou ${timeout / 1000} s)` : ''} (${(r.ms / 1000).toFixed(1)} s)`);
    if (c.salvarCache && !r.timeout && (status === 'passou' || status === 'falhou')) {
      mkdir(cacheDir);
      fs.writeFileSync(c.salvarCache, JSON.stringify({ t: Date.now(), status, extra: res.extra, saida: res.saida }));
    }
    return res;
  }

  const etapas = new Array(plano.length);
  let prox = 0;
  await Promise.all(
    Array.from({ length: Math.min(paralelo, plano.length) }, async () => {
      while (prox < plano.length) {
        const i = prox++;
        etapas[i] = await rodar(plano[i]);
      }
    }),
  );
  return etapas;
}
