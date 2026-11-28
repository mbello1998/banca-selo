#!/usr/bin/env node
// Checagens automaticas da banca-selo · backend. Rodar ANTES de dar nota.
//
//   node check.mjs                      # detecta a stack, roda o que o projeto ja tem, varre o diff
//   node check.mjs --base main          # diff contra o merge-base com main
//   node check.mjs --src src --full     # sem git ou varredura do projeto inteiro
//   node check.mjs --probe out/probe/compare.json --bench out/bench/after.json   # junta os tetos medidos
//
// Etapas (so o que o projeto ja tem configurado; nada e instalado). Rodam EM PARALELO:
//   testes, tipos, lint ...... Node, Python, Go, Rust, JVM (Maven/Gradle), .NET, PHP, Ruby, Swift, C/C++ (CTest)
//   audit .................... npm audit / pip-audit / govulncheck / cargo audit / composer audit / bundle-audit / dotnet
//   varredura do diff ........ segredos (codigo, json, md, yaml, .env), arquivos de credencial, sobras de debug,
//                              conflito de merge (tetos); SQL montado, catch vazio, HTTP/subprocess sem timeout,
//                              conexao por chamada, sleep bloqueante, CORS *, TLS desligado, eval/exec, segredo
//                              no log, JWT sem verificar, aleatorio inseguro, TODO (suspeitas)
// Monorepo: roda as etapas na raiz e em cada subprojeto (package.json, pyproject.toml, go.mod...) que o diff tocou.
//
// Opcoes: --base <ref> (padrao HEAD), --src <pastas> (sem git), --full (varre tudo em --src),
//         --skip testes,tipos,lint,audit,varredura, --sem-executar (nao roda testes/tipos/lint: repositorio de terceiros),
//         --timeout <s> por comando (padrao 300), --jobs <n> etapas ao mesmo tempo (padrao 3), --no-cache,
//         --probe <compare.json> (quebra de contrato -> teto), --bench <bench.json> (notas medidas -> teto),
//         --mutacao <mutacao.json> (placar < 50% no codigo alterado -> teto em correcao),
//         --out <arquivo.json> (padrao out/check-backend.json)
//
// Saida: resumo no console + JSON. Falha automatica limita a nota do criterio (6, ou a nota medida do bench).
// "nao-configurado" NUNCA conta como passou. Codigo de saida 1 se algum criterio ficou limitado.

import fs from 'node:fs';
import path from 'node:path';
import {
  args,
  list,
  mkdir,
  readJson,
  readText,
  gitInfo,
  changes,
  ignored,
  gitignoreMatch,
  walk,
  segredoNaLinha,
  TEXTO_SEGREDO,
  LOCKFILE,
  TEST_FILE,
  SKIP_SEGREDO,
  pastasDeProjeto,
  planoDoProjeto,
  rodarPlano,
  ehCli,
  SUSPEITAS_COMUNS,
  analisarLinha,
  imprimirFim,
} from './_lib.mjs';

process.on('unhandledRejection', (e) => {
  console.error(`\ncheck.mjs: erro inesperado: ${(e && e.stack) || e}\n`);
  process.exit(2);
});

const t0 = Date.now();
const o = args();
const rapido = !!o.rapido;
const semExecutar = !!o['sem-executar'] || rapido;
const skip = new Set([...list(o.skip, []), ...(semExecutar ? ['testes', 'tipos', 'lint'] : []), ...(rapido ? ['audit'] : [])]);
const base = o.base && o.base !== true ? String(o.base) : 'HEAD';
const timeout = (Number(o.timeout) || 300) * 1000;
const jobs = Math.max(1, Number(o.jobs) || 3);
const outFile = path.resolve(o.out && o.out !== true ? o.out : 'out/check-backend.json');
const cacheDir = path.join(path.dirname(outFile), '.cache');

// ---------- escopo: diff (padrao) ou pasta inteira ----------
let modo,
  arquivos,
  linhas = new Map(),
  novos = new Set(),
  gitOk = false;
const info = o.full || rapido ? null : gitInfo(base);
if (info && info.erro) {
  console.error(`\n--base ${info.erro}. Use um ref valido (ex.: --base main) ou --full.\n`);
  process.exit(2);
}
if (info) {
  gitOk = true;
  const ch = changes(info);
  arquivos = ch.arquivos;
  linhas = ch.linhas;
  novos = ch.novos;
  modo = info.semCommit ? 'repo sem commit (tudo e novo)' : base === 'HEAD' ? 'diff contra HEAD' : `diff contra merge-base com ${base}`;
} else {
  modo = o.full ? 'projeto inteiro (--full)' : 'projeto inteiro (sem git)';
  arquivos = walk(list(o.src, ['.']));
}
// bin/, env/, build/, out/, target/, obj/ ficam fora da varredura de codigo, mas entram na de segredo
// (a pasta de saida deste check fica de fora)
const extrasSegredo = new Set();
if (!info) {
  const saida = path.relative(process.cwd(), path.dirname(outFile));
  for (const f of walk(list(o.src, ['.']), { skip: SKIP_SEGREDO })) {
    if (!arquivos.includes(f) && !(saida && (f === saida || f.startsWith(saida + path.sep)))) {
      arquivos.push(f);
      extrasSegredo.add(f);
    }
  }
}

// ---------- etapas: raiz + subprojetos tocados pelo diff ----------
const todasPastas = pastasDeProjeto();
const tocadas = todasPastas.filter((d) => d === '.' || !gitOk || o.full || arquivos.some((f) => path.resolve(f).startsWith(path.resolve(d) + path.sep)));
const { plano, stacks } = planoDoProjeto({ pastas: tocadas, noCache: !!o['no-cache'], cacheDir, semExecutar });
console.error(
  `\nBANCA-SELO BACKEND — rodando ${plano.filter((p) => p.c && !p.c.falta && !skip.has(p.etapa)).length} etapa(s)${tocadas.length > 1 ? ` em ${tocadas.length} pasta(s)` : ''}${semExecutar ? ' (--sem-executar)' : ''}\n`,
);
const etapas = await rodarPlano(plano, { skip, noCache: !!o['no-cache'], cacheDir, timeout, jobs, roots: list(o.src, ['.']), semExecutar });
if (!stacks.length)
  console.error('  nenhuma stack reconhecida (package.json, pyproject.toml, go.mod, Cargo.toml, pom.xml, composer.json, Gemfile...). So a varredura roda.');

// ---------- varredura do codigo ----------
const CODE = /\.(m?[jt]sx?|cjs|cts|mts|py|go|rs|rb|php|java|kt|cs|swift|sql|ya?ml|toml|ini|cfg|conf|properties|sh|ps1|tf)$/i;
const TEST = TEST_FILE; // definicao unica em comum/arquivos.mjs
const ENV_FILE = /(^|[\\/])\.env(\.[\w.-]+)?$|(^|[\\/])[^\\/]+\.env$/i;
const ENV_OK = /\.env\.(example|sample|template|dist)$|(^|[\\/])(example|sample|template)\.env$/i;
// arquivos que guardam credencial pelo proprio nome
const CRED_FILE =
  /(^|[\\/])(client_secret[^\\/]*\.json|credentials?\.json|service[-_]?account[^\\/]*\.json|token\.json|[^\\/]*\.pem|[^\\/]*\.p12|[^\\/]*\.pfx|[^\\/]*\.keystore|id_(rsa|ed25519|ecdsa)|\.npmrc|\.pypirc|cookies\.txt|\.netrc|terraform\.tfstate(\.backup)?)$/i;
const MAX_BYTES = 1024 * 1024; // arquivo > 1 MB: gerado/minificado, fora da varredura

// detectores comuns (DEBUG, CONFLICT, ehCli, SUSPEITAS_COMUNS, ENTRADA) vem do _lib.mjs; aqui so os do backend
const SUSPEITAS = [
  ...SUSPEITAS_COMUNS,
  [
    'conexao-por-chamada',
    /\b(psycopg2?|pymysql|MySQLdb|mysql\.connector|sqlite3|pymongo\.MongoClient|redis\.Redis)\.?(connect)?\(|\bnew (PrismaClient|Pool|MongoClient|Redis)\(|\bcreateConnection\(|keepAlive\s*:\s*false|requests\.Session\(\)/,
  ],
  ['todo-novo', /\b(TODO|FIXME|XXX|HACK)\b/],
];

const varrer = arquivos.filter((f) => (CODE.test(f) || CRED_FILE.test(f) || ENV_FILE.test(f) || TEXTO_SEGREDO.test(f)) && !LOCKFILE.test(f));

const segredos = [],
  debug = [],
  conflitos = [],
  suspeitas = [];
const achados = { segredos, conflitos, debug, suspeitas };
let adicionadas = 0;
if (!skip.has('varredura')) {
  // .env e arquivos de credencial: problema e estar fora do .gitignore (o conteudo nao e lido)
  const sens = varrer.filter((f) => (ENV_FILE.test(f) && !ENV_OK.test(f)) || CRED_FILE.test(f));
  const ign = gitOk ? ignored(sens) : new Set();
  const gi = readText('.gitignore');
  for (const f of sens) {
    const ok = gitOk ? ign.has(path.normalize(f)) : gitignoreMatch(f, gi);
    if (!ok) segredos.push({ at: f, regra: CRED_FILE.test(f) ? 'arquivo-de-credencial-fora-do-gitignore' : 'arquivo-.env-fora-do-gitignore' });
  }
  for (const f of varrer) {
    if (sens.includes(f)) continue;
    let st;
    try {
      st = fs.statSync(f);
    } catch {
      continue;
    }
    if (st.size > MAX_BYTES) continue;
    const novas = novos.has(f) || !gitOk ? null : linhas.get(f) || new Set();
    if (novas && !novas.size) continue; // nada adicionado neste arquivo
    const txt = readText(f);
    if (txt.includes('\u0000')) continue; // binario
    const soSegredo = !CODE.test(f) || extrasSegredo.has(f); // json, md, .env.example, bin/, build/...: so segredo
    const ehTeste = TEST.test(f);
    const ls = txt.split(/\r?\n/);
    const idx = novas ? [...novas].filter((n) => n <= ls.length) : ls.map((_, i) => i + 1);
    if (soSegredo) {
      // segredo nao aceita marcador de falso positivo: comentario nenhum esconde credencial
      for (const n of idx) {
        const regra = ls[n - 1] && segredoNaLinha(ls[n - 1]);
        if (regra) segredos.push({ at: `${f}:${n}`, regra });
      }
      continue;
    }
    // em teste: sleep, conexao direta, log e aleatorio sao normais; o resto (SQL montado, eval...) ainda conta
    const ctx = { f, ehTeste, ehC: ehCli(f, txt), regras: SUSPEITAS, pularNoTeste: /sleep|conexao|log-de|aleatorio/ };
    for (const n of idx) if (ls[n - 1] && ls[n - 1].trim()) analisarLinha(ls[n - 1], `${f}:${n}`, ctx, achados);
    adicionadas += idx.length;
    // arquivo enorme recebendo mais codigo: cada mudanca fica mais cara de revisar (Addy Osmani: ~1000 linhas)
    if (ls.length > 1000 && !ehTeste) suspeitas.push({ at: f, regra: 'arquivo-grande', linha: `${ls.length} linhas; o diff acrescentou ${idx.length}` });
  }
  if (adicionadas > 500)
    suspeitas.push({
      at: '(diff)',
      regra: 'mudanca-grande',
      linha: `${adicionadas} linhas adicionadas: dividir em mudancas menores facilita revisar (refatoracao separada de funcionalidade)`,
    });
  // entrada do usuario primeiro: e o que o avaliador precisa rastrear antes
  suspeitas.sort((a, b) => (b.entradaDoUsuario ? 1 : 0) - (a.entradaDoUsuario ? 1 : 0));
}

// ---------- tetos de nota ----------
const caps = {}; // criterio -> { teto, motivos[] }
const cap = (crit, motivo, teto = 6) => {
  const c = (caps[crit] ||= { teto, motivos: [] });
  c.teto = Math.min(c.teto, teto);
  c.motivos.push(motivo);
};
const naoVerificado = [];
if (semExecutar) naoVerificado.push('--sem-executar: testes, tipos e lint do projeto nao foram rodados');
for (const e of etapas) {
  const tag = `${e.etapa} (${e.stack})`;
  if (e.status === 'falhou') {
    if (e.etapa === 'testes') cap('correcao', `${tag}: ${e.timeout ? 'estourou o tempo' : 'falhou'}`);
    if (e.etapa === 'tipos') {
      cap('correcao', `${tag}: erro de tipo`);
      cap('manutencao', `${tag}: erro de tipo`);
    }
    if (e.etapa === 'lint') cap('manutencao', `${tag}: lint falhou`);
    if (e.etapa === 'audit') cap('seguranca', `${tag}: dependencia com vulnerabilidade alta/critica`);
  }
  if (e.status === 'nao-verificado') naoVerificado.push(`${tag}: ${e.nota || 'nao deu para verificar (offline?)'}`);
  else if (e.nota) naoVerificado.push(`${tag}: ${e.nota}`);
  if (e.status === 'pulado' && !semExecutar) naoVerificado.push(`${tag}: pulado com --skip`);
}
const testes = etapas.filter((e) => e.etapa === 'testes');
// codigo executavel no escopo sem nenhum manifesto (app.py solto, script sem package.json) tambem e
// "correcao nao verificada": ausencia de stack reconhecida nunca vira laudo limpo
const EXEC = /\.(m?[jt]sx?|cjs|cts|mts|py|go|rs|java|kt|cs|php|rb|swift)$/i;
const temCodigo = varrer.some((f) => EXEC.test(f) && !TEST.test(f));
if ((stacks.length || temCodigo) && !testes.some((e) => e.status === 'passou' || e.status === 'falhou')) {
  cap(
    'correcao',
    semExecutar || skip.has('testes')
      ? 'testes nao executados (--sem-executar/--skip): correcao nao verificada'
      : testes.some((e) => e.status === 'nao-verificado')
        ? `testes existem mas nao rodaram: ${testes
            .filter((e) => e.status === 'nao-verificado')
            .map((e) => e.nota)
            .join('; ')}`
        : 'nenhum teste configurado: correcao nao verificada',
  );
}
if (segredos.length) cap('seguranca', `${segredos.length} segredo(s)/credencial(is) exposto(s)`, 4);
if (debug.length) cap('manutencao', `${debug.length} sobra(s) de debug`);
if (debug.some((d) => /console\.log|print|fmt\.Print|System\.out/.test(d.regra))) cap('observabilidade', 'saida de debug no lugar de log estruturado');
if (conflitos.length) {
  cap('correcao', `${conflitos.length} marcador(es) de conflito de merge`);
  cap('manutencao', 'conflito de merge nao resolvido');
}

// probe --compare: quebra de contrato e defeitos de seguranca da API
let probe = null;
if (o.probe && o.probe !== true) {
  probe = readJson(String(o.probe));
  if (!probe) {
    console.error(`--probe: nao consegui ler ${o.probe}`);
    naoVerificado.push(`probe: ${o.probe} ilegivel`);
  } else {
    if (probe.quebras) cap('contrato', `${probe.quebras} quebra(s) no probe --compare (confirme se foram pedidas)`);
    const AUTH = /^(responde-sem-autenticacao|outra-identidade-le-o-mesmo-objeto)$/;
    for (const d of probe.defeitos || []) {
      if (d.tipo === 'erro-com-status-200') cap('contrato', `${d.rota}: status 200 com "error" no corpo (cliente acha que deu certo)`);
      // so e teto em rota declarada em --protegidas; rota publica responde sem login de proposito
      else if (AUTH.test(d.tipo) && d.protegida) cap('seguranca', `${d.rota}: ${d.detalhe}`);
      else if (AUTH.test(d.tipo))
        suspeitas.push({
          at: d.rota,
          regra: `seguranca: ${d.tipo} (medido)`,
          linha: `${d.detalhe}. Se a rota exige login, e falha: passe --protegidas no probe.`,
        });
      else if (d.tipo === 'stack-trace-na-resposta') {
        cap('seguranca', `${d.rota}: ${d.detalhe}`);
        cap('tratamento-de-erros', `${d.rota}: erro vaza detalhe interno`);
      } else suspeitas.push({ at: d.rota || '(api)', regra: `contrato: ${d.tipo}`, linha: d.detalhe });
    }
    // ausencia de medida nunca e "contrato igual"
    if ((probe.semResposta || []).length) {
      cap('contrato', `${probe.semResposta.length} rota(s) sem resposta no depois: contrato nao verificado (${probe.semResposta.slice(0, 3).join('; ')})`);
    }
    const cob = probe.cobertura || {};
    if (!cob.authTestado) naoVerificado.push('probe: autenticacao nao testada (rode o probe com --header)');
    if (!cob.bolaTestado) naoVerificado.push('probe: BOLA/IDOR nao testado (rode o probe com --header-b, token de outro usuario)');
  }
}
// mutate.mjs: os testes pegam uma regressao no codigo alterado?
let mutacao = null;
if (o.mutacao && o.mutacao !== true) {
  mutacao = readJson(String(o.mutacao));
  if (!mutacao) {
    console.error(`--mutacao: nao consegui ler ${o.mutacao}`);
    naoVerificado.push(`mutacao: ${o.mutacao} ilegivel`);
  } else if (mutacao.placar != null && mutacao.total >= 3 && mutacao.placar < 50)
    cap(
      'correcao',
      `mutacao: so ${mutacao.placar}% das mudancas no codigo alterado sao pegas pelos testes (${mutacao.vivos.length} vivo(s): ${mutacao.vivos
        .slice(0, 3)
        .map((v) => `${v.arquivo}:${v.linha} ${v.de}->${v.para}`)
        .join(', ')})`,
    );
  else if (mutacao.placar != null && mutacao.placar < 80)
    suspeitas.push({
      at: '(mutacao)',
      regra: 'mutantes-vivos',
      linha: `${mutacao.placar}% pegos; vivos: ${mutacao.vivos.map((v) => `${v.arquivo}:${v.linha}`).join(', ')}`,
    });
}
// bench: notas medidas viram teto direto (desempenho, conectividade-recursos e console)
let bench = null;
if (o.bench && o.bench !== true) {
  bench = readJson(String(o.bench));
  if (!bench || !bench.notas) {
    console.error(`--bench: nao consegui ler ${o.bench}`);
    naoVerificado.push(`bench: ${o.bench} ilegivel`);
  } else
    for (const crit of ['desempenho', 'conectividade-recursos', 'console']) {
      const n = bench.notas[crit];
      if (n && n.nota == null) naoVerificado.push(`${crit}: ${n.motivos[0]}`);
      if (n && n.nota != null && n.nota < 10) cap(crit, `medido no bench: ${n.motivos.join('; ') || 'nota ' + n.nota}`, n.nota);
    }
  if (bench && bench.regressao) cap('desempenho', `regressao no bench --compare: ${bench.regressao}`, 6);
}

const tetos = Object.fromEntries(Object.entries(caps).map(([k, v]) => [k, v.teto]));
const report = {
  data: new Date().toISOString(),
  duracaoMs: Date.now() - t0,
  stacks,
  pastas: tocadas,
  modo,
  arquivosVarridos: varrer.length,
  tetos,
  motivos: Object.fromEntries(Object.entries(caps).map(([k, v]) => [k, v.motivos])),
  etapas,
  segredos,
  debug,
  conflitos,
  suspeitas,
  naoVerificado,
  probe: probe ? { arquivo: o.probe, quebras: probe.quebras, defeitos: probe.defeitos } : undefined,
  mutacao: mutacao ? { arquivo: o.mutacao, placar: mutacao.placar, total: mutacao.total, vivos: mutacao.vivos } : undefined,
  bench: bench && bench.notas ? { arquivo: o.bench, notas: Object.fromEntries(Object.entries(bench.notas).map(([k, v]) => [k, v.nota])) } : undefined,
};
mkdir(path.dirname(outFile));
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));

// ---------- resumo ----------
const L = (s) => console.log(s);
L('\nBANCA-SELO BACKEND — checagens automaticas\n');
L(`stack ............ ${stacks.join(', ') || 'nao reconhecida'}`);
L(`varredura ........ ${modo}, ${varrer.length} arquivo(s)`);
L('');
for (const e of etapas) {
  L(
    `${(e.etapa + ' (' + e.stack + ')').padEnd(18, '.')} ${e.status}${e.comando ? '  [' + e.comando + (e.cache ? ', cache' : '') + ']' : ''}${e.status === 'nao-verificado' && e.nota ? '  (' + e.nota + ')' : ''}`,
  );
  if (e.status === 'falhou' && e.saida)
    L(
      e.saida
        .split('\n')
        .slice(-8)
        .map((s) => '    | ' + s)
        .join('\n'),
    );
}
const show = (nome, arr, fmt) =>
  L(
    `${nome.padEnd(18, '.')} ${
      arr.length
        ? arr.length +
          '\n' +
          arr
            .slice(0, 10)
            .map((x) => '  ' + fmt(x))
            .join('\n') +
          (arr.length > 10 ? `\n  (+${arr.length - 10})` : '')
        : 'ok'
    }`,
  );
L('');
show('segredos', segredos, (x) => `${x.at}  ${x.regra}  (valor omitido)`);
show('sobras de debug', debug, (x) => `${x.at}  ${x.regra}`);
show('conflito de merge', conflitos, (x) => x.at);
show('suspeitas', suspeitas, (x) => `${x.at}  ${x.regra}${x.entradaDoUsuario ? '  [entrada do usuario na linha]' : ''}`);
if (suspeitas.length) L('  (suspeitas nao limitam nota: o avaliador decide se procedem; falso positivo: comentario "banca:ok" na linha)');
if (bench && bench.notas)
  L(
    `\nbench ............ ${Object.entries(bench.notas)
      .map(([k, v]) => `${k} ${v.nota ?? 'nao medido'}`)
      .join(', ')}`,
  );
if (probe) L(`probe ............ ${probe.quebras} quebra(s) de contrato${(probe.defeitos || []).length ? `, ${probe.defeitos.length} defeito(s)` : ''}`);
if (mutacao)
  L(`mutacao .......... ${mutacao.placar == null ? 'nada para mutar' : `${mutacao.placar}% (${mutacao.mortos} de ${mutacao.total} pegos pelos testes)`}`);
imprimirFim(L, { naoVerificado, caps, outFile, t0 });
process.exit(Object.keys(caps).length ? 1 : 0);
