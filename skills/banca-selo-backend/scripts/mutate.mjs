#!/usr/bin/env node
// Teste de mutacao nas linhas que o diff adicionou: os testes pegam uma regressao de verdade?
//
//   node mutate.mjs                         # ate 8 mutantes nas linhas alteradas (diff contra HEAD)
//   node mutate.mjs --max 15 --base main    # mais mutantes, diff contra o merge-base com main
//   node mutate.mjs --cmd "python -m pytest tests -q -x"   # comando de teste explicito
//
// Cada mutante troca UM operador numa linha alterada (== por !=, < por >=, and por or,
// True por False, + 1 por - 1...), roda os testes e restaura o arquivo. Mutante "morto" =
// os testes falharam (pegaram). Mutante "vivo" = os testes passaram com o codigo errado:
// aquela logica nao esta coberta.
//
// SEGURANCA: o arquivo original fica em memoria e num diario (out/.mutacao-em-andamento.json).
// Ele e restaurado byte a byte no fim de cada mutante, no Ctrl+C e, se o processo cair, no
// inicio da proxima execucao. Nunca rode duas instancias ao mesmo tempo no mesmo projeto.
//
// Opcoes: --max <n> (padrao 8), --base <ref>, --cmd "<comando>", --timeout <s> por rodada
//         (padrao: 3x o tempo da rodada sem mutacao, minimo 60), --out <arquivo> (padrao out/mutacao.json)
// Saida: out/mutacao.json com o placar (passe para check.mjs --mutacao). Codigo 1 se o placar < 50%.

import fs from 'node:fs';
import path from 'node:path';
import { args, mkdir, exists, readJson, tail, runAsync, has, gitInfo, changes, hash, TEST_FILE } from './_lib.mjs';

const o = args();
const MAX = Math.max(1, Number(o.max) || 8);
const base = o.base && o.base !== true ? String(o.base) : 'HEAD';
const outFile = path.resolve(o.out && o.out !== true ? o.out : 'out/mutacao.json');
const DIARIO = path.resolve('out/.mutacao-em-andamento.json');
const L = (s) => console.log(s);

// ---------- recuperacao: execucao anterior caiu no meio de um mutante ----------
// So restaura se o arquivo ainda esta EXATAMENTE como o mutante deixou. Se alguem editou depois
// da queda, nada e sobrescrito: o original vai para <arquivo>.mutacao-original para conferir na mao.
function restaurarDiario() {
  const d = readJson(DIARIO);
  if (!d) return;
  // o diario so pode apontar para arquivo dentro do projeto (nunca escreve fora da pasta atual)
  const alvo = path.resolve(String(d.arquivo || ''));
  if (!d.arquivo || path.relative(process.cwd(), alvo).startsWith('..') || path.isAbsolute(path.relative(process.cwd(), alvo))) {
    console.error(`Diario ${DIARIO} aponta para fora do projeto (${d.arquivo}); ignorado e removido.`);
    fs.unlinkSync(DIARIO);
    return;
  }
  const original = Buffer.from(d.original, 'base64');
  const atual = fs.existsSync(d.arquivo) ? fs.readFileSync(d.arquivo) : null;
  if (atual && d.mutado && hash(atual) === d.mutado) {
    fs.writeFileSync(d.arquivo, original);
    console.error(`Restaurado ${d.arquivo} de uma execucao anterior que caiu no meio da mutacao.`);
  } else if (!(atual && atual.equals(original))) {
    fs.writeFileSync(d.arquivo + '.mutacao-original', original);
    console.error(`ATENCAO: ${d.arquivo} mudou depois da execucao que caiu. Nada foi sobrescrito; o original esta em ${d.arquivo}.mutacao-original.`);
  }
  fs.unlinkSync(DIARIO);
}
restaurarDiario();

// ---------- comando de teste ----------
function comandoTeste() {
  if (o.cmd && o.cmd !== true) {
    // respeita aspas: --cmd "pytest -k 'nome com espaco'"
    const p = [...String(o.cmd).matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((x) => x[1] ?? x[2] ?? x[3]);
    return { cmd: p[0], args: p.slice(1), label: String(o.cmd) };
  }
  const pkg = readJson('package.json');
  if (pkg && pkg.scripts && pkg.scripts.test && !/no test specified/.test(pkg.scripts.test)) {
    const pm = exists('pnpm-lock.yaml') ? 'pnpm' : exists('yarn.lock') ? 'yarn' : 'npm';
    return { cmd: pm, args: ['test'], label: `${pm} test` };
  }
  const py = ['python', 'python3', 'py'].find(has);
  if (py && (exists('pyproject.toml') || exists('requirements.txt') || exists('setup.py') || exists('setup.cfg'))) {
    const cfg = exists('pytest.ini') || /\[tool\.pytest/.test(fs.existsSync('pyproject.toml') ? fs.readFileSync('pyproject.toml', 'utf8') : '');
    const dir = cfg ? null : ['tests', 'test'].find((d) => exists(d));
    return { cmd: py, args: ['-m', 'pytest', '-q', '-x', '-p', 'no:cacheprovider', ...(dir ? [dir] : [])], label: `pytest${dir ? ' ' + dir : ''} -x` };
  }
  if (exists('go.mod') && has('go')) return { cmd: 'go', args: ['test', './...'], label: 'go test ./...' };
  if (exists('Cargo.toml') && has('cargo')) return { cmd: 'cargo', args: ['test', '--quiet'], label: 'cargo test' };
  return null;
}

// ---------- operadores de mutacao ----------
// [regex, troca, linguagens]. Uma troca por mutante, na primeira ocorrencia fora de string/comentario.
const OPS = [
  [/===/, '!==', /js|ts/],
  [/!==/, '===', /js|ts/],
  [/(?<![=!<>])==(?!=)/, '!=', /./],
  [/!=(?!=)/, '==', /./],
  [/<=/, '>', /./],
  [/>=/, '<', /./],
  [/(?<![<=-])<(?![<=-])/, '>=', /py|go/],
  [/(?<![>=-])>(?![>=])/, '<=', /py|go/],
  // Rust: < e > tambem sao genericos (Vec<u8>); so com espaco dos dois lados e comparacao
  // (senao o mutante nem compila e conta como "morto", inflando o placar)
  [/(?<=\s)<(?=\s)/, '>=', /rs/],
  [/(?<=\s)>(?=\s)/, '<=', /rs/],
  [/&&/, '||', /js|ts|go|rs/],
  [/\|\|/, '&&', /js|ts|go|rs/],
  [/\band\b/, 'or', /py/],
  [/\bor\b/, 'and', /py/],
  [/\bTrue\b/, 'False', /py/],
  [/\bFalse\b/, 'True', /py/],
  [/\btrue\b/, 'false', /js|ts|go|rs/],
  [/\bfalse\b/, 'true', /js|ts|go|rs/],
  [/\bnot /, '', /py/],
  [/\+ 1\b/, '- 1', /./],
  [/- 1\b/, '+ 1', /./],
];
const LANG = (f) =>
  /\.py$/.test(f)
    ? 'py'
    : /\.(m?[jt]sx?|cjs|cts|mts)$/.test(f)
      ? /\.tsx?$|\.cts$|\.mts$/.test(f)
        ? 'ts'
        : 'js'
      : /\.go$/.test(f)
        ? 'go'
        : /\.rs$/.test(f)
          ? 'rs'
          : null;
const TEST = TEST_FILE; // definicao unica em comum/arquivos.mjs

// troca o conteudo de strings por '_' (mesmo tamanho) e corta comentario: o operador achado esta no codigo
function mascarar(line, lang) {
  let out = '',
    q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      out += c === q && line[i - 1] !== '\\' ? ((q = null), c) : '_';
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      q = c;
      out += c;
      continue;
    }
    if ((lang === 'py' && c === '#') || (lang !== 'py' && c === '/' && line[i + 1] === '/')) break;
    out += c;
  }
  return out;
}
const IGNORAR =
  /^\s*(import |from \S+ import|#|\/\/|\*|\/\*|print\(|console\.|log\.|logger\.|logging\.|assert )|^\s*(def |class |function |async function |export (default )?(function|class) )/;

function candidatos(arquivos, linhas, novos) {
  const lista = [];
  for (const f of arquivos) {
    const lang = LANG(f);
    if (!lang || TEST.test(f)) continue;
    let txt;
    try {
      txt = fs.readFileSync(f, 'utf8');
    } catch {
      continue;
    }
    const ls = txt.split(/\r?\n/);
    const alvo = novos.has(f) ? ls.map((_, i) => i + 1) : [...(linhas.get(f) || [])];
    for (const n of alvo) {
      const l = ls[n - 1];
      if (!l || IGNORAR.test(l)) continue;
      const m = mascarar(l, lang);
      const usados = new Set(); // posicao ja mutada (=== nao gera tambem o mutante de ==)
      for (const [re, troca, langs] of OPS) {
        if (!langs.test(lang)) continue;
        const hit = re.exec(m);
        if (!hit || [...usados].some((p) => Math.abs(p - hit.index) < 3)) continue;
        usados.add(hit.index);
        const nova = l.slice(0, hit.index) + troca + l.slice(hit.index + hit[0].length);
        // um mutante por operador: em "idade >= 18 and saldo > 0" sao 3 regras a conferir
        lista.push({ arquivo: f, linha: n, de: hit[0].trim(), para: troca.trim() || '(removido)', nova, original: l });
      }
    }
  }
  return lista;
}

// espalha a amostra pelo diff (nao so o comeco do primeiro arquivo)
const amostra = (arr, k) => (arr.length <= k ? arr : Array.from({ length: k }, (_, i) => arr[Math.floor((i * arr.length) / k)]));

// ---------- execucao ----------
const info = gitInfo(base);
if (!info) {
  console.error('mutate.mjs precisa de git (usa o diff para achar o codigo alterado).');
  process.exit(2);
}
if (info.erro) {
  console.error(info.erro);
  process.exit(2);
}
const ch = changes(info);
const todos = candidatos(ch.arquivos, ch.linhas, ch.novos);
const tc = comandoTeste();
if (!tc) {
  console.error('Nenhum comando de teste achado. Use --cmd "<comando>".');
  process.exit(2);
}
if (!todos.length) {
  L('\nBANCA-SELO BACKEND — mutacao\n\nnenhuma linha alterada com operador para mutar (so declaracoes, imports, logs ou testes).\n');
  mkdir(path.dirname(outFile));
  fs.writeFileSync(outFile, JSON.stringify({ data: new Date().toISOString(), total: 0, placar: null }, null, 2));
  process.exit(0);
}

const escolhidos = amostra(todos, MAX);
console.error(`\nBANCA-SELO BACKEND — mutacao: ${escolhidos.length} de ${todos.length} mutante(s) possiveis, testes: ${tc.label}\n`);
const t0 = Date.now();
const base0 = await runAsync(tc.cmd, tc.args, { timeout: 600000 });
if (base0.code !== 0) {
  console.error(`Os testes ja falham SEM mutacao (${base0.timeout ? 'estourou o tempo' : 'codigo ' + base0.code}). Corrija antes:\n${tail(base0.out, 12)}`);
  process.exit(2);
}
const TO = (Number(o.timeout) || Math.max(60, Math.ceil((base0.ms * 3) / 1000))) * 1000;

let atual = null;
const restaurar = () => {
  if (atual) {
    fs.writeFileSync(atual.arquivo, atual.buf);
    atual = null;
    try {
      fs.unlinkSync(DIARIO);
    } catch {
      /* banca:ok diario ja removido */
    }
  }
};
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.on(sig, () => {
    restaurar();
    process.exit(130);
  });
process.on('exit', restaurar);

const res = [];
mkdir(path.dirname(DIARIO));
for (const [i, m] of escolhidos.entries()) {
  const buf = fs.readFileSync(m.arquivo);
  const txt = buf.toString('utf8'),
    eol = txt.includes('\r\n') ? '\r\n' : '\n';
  const ls = txt.split(/\r?\n/);
  if (ls[m.linha - 1] !== m.original) {
    res.push({ ...m, status: 'pulado', motivo: 'linha mudou durante a execucao' });
    continue;
  }
  ls[m.linha - 1] = m.nova;
  atual = { arquivo: m.arquivo, buf };
  const mutado = Buffer.from(ls.join(eol));
  fs.writeFileSync(DIARIO, JSON.stringify({ arquivo: m.arquivo, original: buf.toString('base64'), mutado: hash(mutado) }));
  fs.writeFileSync(m.arquivo, mutado);
  let r;
  try {
    r = await runAsync(tc.cmd, tc.args, { timeout: TO });
  } finally {
    restaurar();
  }
  const status = r.timeout ? 'morto (timeout)' : r.code === 0 ? 'vivo' : 'morto';
  res.push({ arquivo: m.arquivo, linha: m.linha, de: m.de, para: m.para, status, ms: r.ms });
  console.error(`  [${i + 1}/${escolhidos.length}] ${m.arquivo}:${m.linha}  ${m.de} -> ${m.para}  ... ${status} (${(r.ms / 1000).toFixed(1)} s)`);
}

// confere que nada ficou mutado
for (const m of escolhidos) {
  const ls = fs.readFileSync(m.arquivo, 'utf8').split(/\r?\n/);
  if (ls[m.linha - 1] !== m.original) console.error(`ATENCAO: ${m.arquivo}:${m.linha} nao bate com o original. Confira com git diff.`);
}

const validos = res.filter((r) => r.status !== 'pulado');
const mortos = validos.filter((r) => r.status.startsWith('morto')).length;
const placar = validos.length ? Math.round((mortos / validos.length) * 100) : null;
const vivos = validos.filter((r) => r.status === 'vivo');
mkdir(path.dirname(outFile));
fs.writeFileSync(
  outFile,
  JSON.stringify(
    {
      data: new Date().toISOString(),
      comando: tc.label,
      possiveis: todos.length,
      total: validos.length,
      mortos,
      placar,
      vivos,
      mutantes: res,
      duracaoS: Math.round((Date.now() - t0) / 1000),
    },
    null,
    2,
  ),
);

L('\nBANCA-SELO BACKEND — mutacao\n');
L(
  `placar ........... ${placar == null ? '-' : placar + '%'}  (${mortos} de ${validos.length} mutante(s) pegos pelos testes; ${todos.length} possiveis no diff)`,
);
if (vivos.length) {
  L('vivos (logica alterada que nenhum teste confere):');
  vivos.forEach((v) => L(`  ${v.arquivo}:${v.linha}  ${v.de} -> ${v.para}`));
}
L(`\nrelatorio: ${path.relative(process.cwd(), outFile)}  (${Math.round((Date.now() - t0) / 1000)} s; passe para check.mjs --mutacao)\n`);
process.exit(placar != null && placar < 50 ? 1 : 0);
