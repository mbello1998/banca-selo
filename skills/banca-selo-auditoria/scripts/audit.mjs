#!/usr/bin/env node
// Auditoria universal da banca-selo (qualquer linguagem, projeto inteiro ou --diff).
//
//   node audit.mjs                           # projeto inteiro (raiz + subprojetos de monorepo)
//   node audit.mjs --diff main               # apenas o diff contra main (merge-base)
//   node audit.mjs --src packages            # pasta(s) especifica(s) na varredura
//   node audit.mjs --arch out/audit-arch.json --deps out/audit-deps.json
//   node audit.mjs --sem-executar            # repositorio de terceiros: nao roda testes/tipos/lint do projeto
//
// Opcoes: --skip testes,tipos,lint,audit,varredura,historico, --timeout <s> por comando (padrao 300),
//         --jobs <n> (padrao 3), --no-cache, --historico <n commits> (padrao 200), --out <arquivo.json>
//
// SEGURANCA: testes, tipos e lint executam o codigo do proprio projeto (npm test roda o que o
// package.json mandar). Em repositorio que voce nao confia, use --sem-executar.
// Zero dependencias: Node 18+ apenas. Usa as ferramentas que o projeto ja tem (nunca instala nada).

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
  segredosNoHistorico,
  TEXTO_SEGREDO,
  LOCKFILE,
  SKIP_DIR,
  SKIP_SEGREDO,
  TEST_FILE,
  pastasDeProjeto,
  planoDoProjeto,
  rodarPlano,
  ehCli,
  SUSPEITAS_COMUNS,
  analisarLinha,
  imprimirFim,
} from './_lib.mjs';

process.on('unhandledRejection', (e) => {
  console.error(`\naudit.mjs: erro inesperado: ${(e && e.stack) || e}\n`);
  process.exit(2);
});

const t0 = Date.now();
const o = args();
const rapido = !!o.rapido;
const semExecutar = !!o['sem-executar'] || rapido;
const skip = new Set([...list(o.skip, []), ...(semExecutar ? ['testes', 'tipos', 'lint'] : []), ...(rapido ? ['audit', 'historico'] : [])]);
const roots = list(o.src, ['.']);
const timeout = (Number(o.timeout) || 300) * 1000;
const jobs = Math.max(1, Number(o.jobs) || 3);
const outFile = path.resolve(o.out && o.out !== true ? o.out : 'out/audit.json');
const cacheDir = path.join(path.dirname(outFile), '.cache');
const WIN = process.platform === 'win32';

// ---------- escopo ----------
let modo,
  arquivos,
  linhas = new Map(),
  novos = new Set(),
  gitOk = false;
const info = o.diff ? gitInfo(o.diff === true ? 'HEAD' : String(o.diff)) : null;
if (info && info.erro) {
  console.error(`\n--diff ${info.erro}. Use --diff HEAD/main ou sem --diff.\n`);
  process.exit(2);
}
if (o.diff && !info) {
  console.error('\n--diff exige repositorio git.\n');
  process.exit(2);
}
if (info) {
  gitOk = true;
  const ch = changes(info);
  arquivos = ch.arquivos;
  linhas = ch.linhas;
  novos = ch.novos;
  modo = info.semCommit ? 'repo sem commit (tudo e novo)' : o.diff === true || o.diff === 'HEAD' ? 'diff contra HEAD' : `diff contra merge-base com ${o.diff}`;
} else {
  gitOk = !!gitInfo('HEAD');
  arquivos = walk(roots);
  modo = o.src ? `escopo (${roots.join(', ')})` : 'projeto inteiro';
}

const CODE_EXT =
  /\.(m?[jt]sx?|cjs|cts|mts|py|go|rs|java|kt|kts|cs|php|rb|swift|c|cc|cpp|h|hpp|astro|vue|svelte|html|css|scss|sql|sh|ps1|tf|hcl|dart|ya?ml|toml|ini|cfg|conf|properties)$/i;
const SENS_NAME =
  /(^|[\\/])(\.env(\.[\w.-]+)?|[^\\/]+\.env|client_secret[^\\/]*\.json|credentials?\.json|service[-_]?account[^\\/]*\.json|token\.json|[^\\/]*\.pem|[^\\/]*\.p12|[^\\/]*\.pfx|[^\\/]*\.keystore|id_(rsa|ed25519|ecdsa)|\.npmrc|\.pypirc|cookies\.txt|\.netrc|settings\.local\.json|terraform\.tfstate(\.backup)?)$/i;
const ENV_OK = /\.env\.(example|sample|template|dist)$|(^|[\\/])(example|sample|template)\.env$/i;
const DOCKER_FILE = /(^|[\\/])(Dockerfile(\.[^\\/]+)?|[^\\/]+\.Dockerfile|docker-compose\.ya?ml|compose\.ya?ml)$/i;
const GHA_FILE = /(^|[\\/])\.github[\\/]workflows[\\/][^\\/]+\.ya?ml$/i;
const AGENT_CFG = /(^|[\\/])(\.claude|\.gemini|\.codex|\.cursor)[\\/]|mcp[^\\/]*\.json$/i;

const porExt = {};
for (const f of arquivos) {
  if (!CODE_EXT.test(f) && !DOCKER_FILE.test(f)) continue;
  const ext = path.extname(f).toLowerCase() || path.basename(f);
  porExt[ext] = (porExt[ext] || 0) + 1;
}
const codeFiles = arquivos.filter((f) => (CODE_EXT.test(f) || DOCKER_FILE.test(f)) && !LOCKFILE.test(f));
const escala = codeFiles.length < 20 ? 'SMALL' : codeFiles.length <= 200 ? 'MEDIUM' : 'LARGE';

// ---------- etapas por pasta (raiz + subprojetos de monorepo) ----------
const pastasProjeto = pastasDeProjeto();
const { plano, stacks: stacksPlano } = planoDoProjeto({ pastas: pastasProjeto, noCache: !!o['no-cache'], cacheDir, semExecutar });
const stacks = new Set(stacksPlano);
if (arquivos.some((f) => DOCKER_FILE.test(f))) stacks.add('docker');
if (arquivos.some((f) => GHA_FILE.test(f))) stacks.add('github-actions');
if (arquivos.some((f) => /\.tf$/i.test(f))) stacks.add('terraform');
const nEtapas = plano.filter((p) => p.c && !p.c.falta && !skip.has(p.etapa)).length;
console.error(
  `\nBANCA-SELO AUDITORIA — escopo ${modo} (${codeFiles.length} arquivo(s), escala ${escala}), ${nEtapas} etapa(s)${semExecutar ? ', --sem-executar' : ''}\n`,
);
const etapas = await rodarPlano(plano, { skip, noCache: !!o['no-cache'], cacheDir, timeout, jobs, roots, semExecutar });

// ---------- varredura universal ----------
// detectores comuns (DEBUG, CONFLICT, ehCli, SUSPEITAS_COMUNS, ENTRADA) vem do _lib.mjs; aqui so os exclusivos da auditoria
const SUSPEITAS = [
  ...SUSPEITAS_COMUNS,
  [
    'sharp-edge-cripto-fraca',
    /\b(hashlib\.(md5|sha1)|crypto\.createHash\(['"](?:md5|sha1)['"]\)|MessageDigest\.getInstance\(["'](?:MD5|SHA-?1)["']\)|alg['"]?\s*[:=]\s*['"]none['"])/i,
  ], // banca:ok definicao do detector
  ['sharp-edge-timeout-zero', /\b(timeout|lifetime|ttl|max_attempts)\s*=\s*(?:0|-1)\b/], // banca:ok definicao do detector
  ['supressao-de-tipos', /\b(@ts-ignore|@ts-nocheck|#\s*type:\s*ignore|as\s+any\b)/], // banca:ok definicao do detector
];

const segredos = [],
  segredosHistorico = [],
  debug = [],
  conflitos = [],
  suspeitas = [],
  linksQuebrados = [],
  configRisco = [];
const achados = { segredos, conflitos, debug, suspeitas };
const MAX_BYTES = 1024 * 1024;
let historico = null;

if (!skip.has('varredura')) {
  const gi = readText('.gitignore');
  const ehIgnorado = (() => {
    if (!gitOk) return (f) => gitignoreMatch(f, gi);
    const ign = ignored(arquivos);
    return (f) => ign.has(path.normalize(f));
  })();

  // arquivo sensivel pelo nome: o problema e estar fora do .gitignore (o conteudo nao e lido)
  for (const f of arquivos.filter((x) => SENS_NAME.test(x) && !ENV_OK.test(x))) {
    if (!ehIgnorado(f)) segredos.push({ at: f, regra: /\.env/i.test(f) ? 'arquivo-.env-fora-do-gitignore' : 'arquivo-sensivel-fora-do-gitignore' });
  }

  // texto que nao e codigo (json, md, yaml, .env.example...): so segredo
  // Projeto inteiro: bin/, env/, build/, out/, target/ e obj/ ficam fora da varredura de codigo (gerado),
  // mas entram na de segredo. A pasta de saida desta propria auditoria fica de fora.
  const saida = path.relative(process.cwd(), path.dirname(outFile));
  const daSaida = (f) => !!saida && (f === saida || f.startsWith(saida + path.sep));
  const extras = o.diff
    ? []
    : walk(roots, { skip: SKIP_SEGREDO }).filter((f) => !arquivos.includes(f) && !daSaida(f) && (CODE_EXT.test(f) || TEXTO_SEGREDO.test(f)));
  const soTexto = arquivos.filter((f) => TEXTO_SEGREDO.test(f) && !CODE_EXT.test(f));
  const textos = [...soTexto, ...extras].filter((f) => !LOCKFILE.test(f) && !SENS_NAME.test(f) && !ehIgnorado(f));
  for (const f of textos) {
    let st;
    try {
      st = fs.statSync(f);
    } catch {
      continue;
    }
    if (st.size > MAX_BYTES) continue;
    const ls = readText(f).split(/\r?\n/);
    const novas = o.diff && !novos.has(f) ? linhas.get(f) || new Set() : null;
    for (const n of novas ? [...novas] : ls.map((_, i) => i + 1)) {
      const l = ls[n - 1];
      if (!l) continue; // banca:ok nao vale para segredo
      const regra = segredoNaLinha(l);
      if (regra) segredos.push({ at: `${f}:${n}`, regra });
    }
  }

  for (const f of codeFiles) {
    if (SENS_NAME.test(f) || ehIgnorado(f)) continue;
    let st;
    try {
      st = fs.statSync(f);
    } catch {
      continue;
    }
    if (st.size > MAX_BYTES) continue;
    const txt = readText(f);
    if (!txt || txt.includes('\u0000')) continue;
    const ehTeste = TEST_FILE.test(f);
    const ls = txt.split(/\r?\n/);
    const novas = o.diff && !novos.has(f) ? linhas.get(f) || new Set() : null;
    const idx = novas ? [...novas].filter((n) => n <= ls.length) : ls.map((_, i) => i + 1);
    // em teste, a auditoria so procura segredo, conflito e sobra de debug (padrao inseguro em teste e esperado)
    const ctx = { f, ehTeste, ehC: ehCli(f, txt), regras: SUSPEITAS, pularNoTeste: /./ };
    for (const n of idx) if (ls[n - 1] && ls[n - 1].trim()) analisarLinha(ls[n - 1], `${f}:${n}`, ctx, achados);

    if (ls.length > 1000 && !ehTeste) suspeitas.push({ at: f, regra: 'arquivo-gigante', linha: `${ls.length} linhas` });

    // Docker / Compose
    if (/Dockerfile/i.test(path.basename(f))) {
      if (!/^\s*USER\s+/m.test(txt)) suspeitas.push({ at: f, regra: 'docker-sem-user', linha: 'Dockerfile sem instrucao USER (pode rodar como root)' });
      if (/^\s*FROM\s+\S+:latest\b/im.test(txt) || /^\s*FROM\s+[^\s:@]+\s*$/im.test(txt))
        suspeitas.push({ at: f, regra: 'docker-tag-latest', linha: 'FROM sem versao fixa (:latest ou sem tag)' });
      if (/curl[^\n]*\|\s*(?:ba)?sh\b|wget[^\n]*\|\s*(?:ba)?sh\b/i.test(txt))
        suspeitas.push({ at: f, regra: 'docker-pipe-to-shell', linha: 'curl/wget canalizado para shell no build' });
      if (/^\s*(ENV|ARG)\s+\w*(PASSWORD|SECRET|TOKEN|API_?KEY)\w*[\s=]+\S+/im.test(txt))
        suspeitas.push({ at: f, regra: 'docker-segredo-em-env', linha: 'ENV/ARG com nome de segredo e valor fixo (fica gravado na imagem)' });
    }
    // GitHub Actions
    if (GHA_FILE.test(f)) {
      if (/pull_request_target\b/.test(txt) && /actions\/checkout/.test(txt))
        suspeitas.push({
          at: f,
          regra: 'gha-pull-request-target',
          linha: 'pull_request_target com checkout (risco de RCE em PRs de fork)',
          entradaDoUsuario: true,
        });
      if (/\$\{\{\s*github\.event\.(?:issue|pull_request|comment|head_commit|discussion|review)/.test(txt))
        suspeitas.push({ at: f, regra: 'gha-script-injection', linha: 'github.event.* interpolado em workflow', entradaDoUsuario: true });
      if (/uses:\s*[\w.-]+\/[\w.-]+@(?:main|master)\b/.test(txt))
        suspeitas.push({ at: f, regra: 'gha-action-sem-pin', linha: 'Action referenciada por @main/@master em vez de tag/SHA' });
      if (!/^\s*permissions\s*:/m.test(txt) || /permissions\s*:\s*write-all/.test(txt))
        suspeitas.push({ at: f, regra: 'gha-permissoes-amplas', linha: 'workflow sem bloco permissions (token com permissao padrao) ou write-all' });
    }
  }

  // Config de agentes / MCP
  for (const f of arquivos.filter((x) => AGENT_CFG.test(x) && /\.(json|ya?ml|toml|sh|ps1)$/i.test(x))) {
    const txt = readText(f);
    if (/--dangerously-skip-permissions|allowedTools[^}]*["']\*["']|"autoApprove"\s*:\s*true|"defaultMode"\s*:\s*"bypassPermissions"/i.test(txt)) {
      configRisco.push({ at: f, regra: 'agente-permissao-aberta', linha: 'permissao irrestrita/skip-permissions em arquivo de configuracao' });
    }
  }

  // Links internos quebrados em qualquer Markdown do projeto
  for (const f of arquivos.filter((x) => /\.mdx?$/i.test(x) && !x.split(/[\\/]/).some((p) => SKIP_DIR.test(p)))) {
    const txt = readText(f)
      .replace(/```[\s\S]*?```/g, '')
      .replace(/`[^`\n]*`/g, ''); // codigo nao e link
    const dir = path.dirname(path.resolve(f));
    for (const m of txt.matchAll(/\]\(\s*<?([^)\s#>]+)>?(?:#[^)]*)?(?:\s+"[^"]*")?\)/g)) {
      const link = m[1];
      if (/^([a-z][a-z0-9+.-]*:|\/\/|\$|\{|%)/i.test(link) || link.includes('*')) continue;
      let alvo;
      try {
        alvo = path.resolve(dir, decodeURIComponent(link.split('?')[0]));
      } catch {
        alvo = path.resolve(dir, link);
      }
      if (!fs.existsSync(alvo)) linksQuebrados.push({ at: f, link });
    }
  }

  // Historico recente: segredo apagado do arquivo continua no git e precisa ser revogado
  if (gitOk && !o.diff && !skip.has('historico')) {
    historico = segredosNoHistorico({ n: Number(o.historico) || 200 });
    for (const a of historico.achados)
      (TEST_FILE.test(a.at) ? suspeitas : segredosHistorico).push(
        TEST_FILE.test(a.at) ? { at: a.at, regra: `segredo-no-historico-de-teste (${a.regra})`, linha: '(valor omitido)' } : a,
      );
  }

  suspeitas.sort((a, b) => (b.entradaDoUsuario ? 1 : 0) - (a.entradaDoUsuario ? 1 : 0));
}

// ---------- tetos de nota ----------
const caps = {};
const cap = (crit, motivo, teto = 6) => {
  const c = (caps[crit] ||= { teto, motivos: [] });
  c.teto = Math.min(c.teto, teto);
  c.motivos.push(motivo);
};
const naoVerificado = [];
if (semExecutar) naoVerificado.push('--sem-executar: testes, tipos e lint do projeto nao foram rodados');
// subprojetos ficam em report.subprojetos; so vira "nao verificado" se bateu o limite (pode ter mais)
if (pastasProjeto.length > 12) naoVerificado.push(`monorepo: limite de 12 subprojetos atingido (profundidade 3); rode com --src em cada pacote restante`);

for (const e of etapas) {
  const tag = `${e.etapa} (${e.stack})`;
  if (e.status === 'falhou') {
    if (e.etapa === 'testes') {
      cap('confiabilidade', `${tag}: ${e.timeout ? 'estourou o tempo' : 'falhou'}`);
      cap('cobertura-verificacao', `${tag}: testes quebrados`);
    }
    if (e.etapa === 'tipos') {
      cap('confiabilidade', `${tag}: erro de tipo`);
      cap('manutencao', `${tag}: erro de tipo`);
    }
    if (e.etapa === 'lint') cap('manutencao', `${tag}: lint falhou`);
    if (e.etapa === 'audit') {
      cap('seguranca', `${tag}: vulnerabilidade alta/critica`);
      cap('supply-chain', `${tag}: vulnerabilidade alta/critica`);
    }
  }
  if (e.status === 'nao-verificado') naoVerificado.push(`${tag}: ${e.nota || 'nao deu para verificar (offline?)'}`);
  else if (e.nota) naoVerificado.push(`${tag}: ${e.nota}`);
  if (e.status === 'pulado' && !semExecutar) naoVerificado.push(`${tag}: pulado com --skip`);
}

const codeExec = codeFiles.filter((f) => /\.(m?[jt]sx?|cjs|cts|mts|py|go|rs|java|kt|cs|php|rb|swift|c|cc|cpp)$/i.test(f) && !TEST_FILE.test(f));
const testes = etapas.filter((e) => e.etapa === 'testes');
const temTestes = testes.some((e) => e.status === 'passou' || e.status === 'falhou');
if (codeExec.length > 0 && !temTestes) {
  const porque =
    semExecutar || skip.has('testes')
      ? 'testes nao executados (--sem-executar/--skip)'
      : testes.some((e) => e.status === 'nao-verificado')
        ? `testes existem mas nao rodaram: ${testes
            .filter((e) => e.status === 'nao-verificado')
            .map((e) => e.nota)
            .join('; ')}`
        : 'nenhum teste configurado para codigo executavel';
  cap('cobertura-verificacao', porque);
  cap('confiabilidade', 'sem suite de testes verificada');
}
if (segredos.length) {
  cap('seguranca', `${segredos.length} segredo(s)/arquivo(s) sensivel(is)`, 4);
  cap('higiene-repo', `${segredos.length} item(ns) sensivel(is) no repositorio`);
}
if (segredosHistorico.length)
  cap('seguranca', `${segredosHistorico.length} segredo(s) no historico do git (revogar a credencial; apagar do arquivo nao basta)`, 4);
if (conflitos.length) {
  cap('confiabilidade', `${conflitos.length} conflito(s) de merge`);
  cap('manutencao', 'conflito de merge nao resolvido');
}
if (debug.length) cap('manutencao', `${debug.length} sobra(s) de debug`);
if (debug.some((d) => /console\.log|print|fmt\.Print|System\.out/.test(d.regra))) cap('observabilidade', 'sobra de debug no lugar de logger');
if (configRisco.length) cap('seguranca', `${configRisco.length} configuracao(oes) de agente com permissao irrestrita`);
if (linksQuebrados.length) cap('higiene-repo', `${linksQuebrados.length} link(s) interno(s) quebrado(s) na documentacao`);
if (historico && !historico.verificado) naoVerificado.push('historico do git: nao deu para ler');

// Integracao --arch e --deps
let arch = null,
  deps = null;
if (o.arch && o.arch !== true) {
  arch = readJson(String(o.arch));
  if (!arch) {
    console.error(`--arch: nao consegui ler ${o.arch}`);
    naoVerificado.push(`arquitetura: ${o.arch} ilegivel`);
  } else {
    if (arch.ciclos && arch.ciclos.length) cap('arquitetura', `${arch.ciclos.length} ciclo(s) de dependencia entre modulos`);
    if (arch.gigantes && arch.gigantes.length > 2) cap('arquitetura', `${arch.gigantes.length} arquivos > 1000 linhas (monolitos)`);
    for (const g of arch.grafoNaoCoberto || []) naoVerificado.push(`arquitetura: imports de ${g} nao mapeados (ciclos/fan-in nao medidos para essa linguagem)`);
  }
} else naoVerificado.push('arquitetura: rode arch.mjs e passe --arch out/audit-arch.json');
if (o.deps && o.deps !== true) {
  deps = readJson(String(o.deps));
  if (!deps) {
    console.error(`--deps: nao consegui ler ${o.deps}`);
    naoVerificado.push(`supply-chain: ${o.deps} ilegivel`);
  } else {
    if (deps.semLockfile && deps.semLockfile.length) cap('supply-chain', `manifesto sem lockfile: ${deps.semLockfile.join(', ')}`);
    if (deps.inseguras && deps.inseguras.length)
      cap('supply-chain', `${deps.inseguras.length} dependencia(s) sem pinagem/origem insegura (*, latest, http://)`);
    for (const x of deps.naoVerificado || []) naoVerificado.push(`supply-chain: ${x}`);
  }
} else naoVerificado.push('supply-chain: rode deps.mjs e passe --deps out/audit-deps.json');

const tetos = Object.fromEntries(Object.entries(caps).map(([k, v]) => [k, v.teto]));
const report = {
  data: new Date().toISOString(),
  duracaoMs: Date.now() - t0,
  modo,
  escala,
  totalArquivos: codeFiles.length,
  porExtensao: porExt,
  stacks: [...stacks],
  subprojetos: pastasProjeto,
  tetos,
  motivos: Object.fromEntries(Object.entries(caps).map(([k, v]) => [k, v.motivos])),
  etapas,
  segredos,
  segredosHistorico,
  debug,
  conflitos,
  configRisco,
  linksQuebrados,
  suspeitas,
  naoVerificado,
  arch: arch
    ? {
        arquivo: o.arch,
        ciclos: (arch.ciclos || []).length,
        duplicados: (arch.duplicados || []).length,
        hotspots: (arch.hotspots || []).slice(0, 5),
        grafoNaoCoberto: arch.grafoNaoCoberto,
      }
    : undefined,
  deps: deps ? { arquivo: o.deps, semLockfile: deps.semLockfile, inseguras: deps.inseguras, installScripts: deps.installScripts } : undefined,
};
mkdir(path.dirname(outFile));
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));

const L = (s) => console.log(s);
L('\nBANCA-SELO AUDITORIA — checagens automaticas\n');
L(`escopo ........... ${modo} (${codeFiles.length} arquivo(s), escala ${escala})`);
L(`stacks ........... ${[...stacks].join(', ') || 'nenhuma reconhecida'}`);
L('');
for (const e of etapas) {
  L(
    `${(e.etapa + ' (' + e.stack + ')').padEnd(18, '.')} ${e.status}${e.comando ? '  [' + e.comando + (e.cache ? ', cache' : '') + ']' : ''}${e.status === 'nao-verificado' && e.nota ? '  (' + e.nota + ')' : ''}`,
  );
  if (e.status === 'falhou' && e.saida)
    L(
      e.saida
        .split('\n')
        .slice(-6)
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
            .slice(0, 8)
            .map((x) => '  ' + fmt(x))
            .join('\n') +
          (arr.length > 8 ? `\n  (+${arr.length - 8})` : '')
        : 'ok'
    }`,
  );
L('');
show('segredos', segredos, (x) => `${x.at}  ${x.regra}  (valor omitido)`);
if (historico) show('historico git', segredosHistorico, (x) => `${x.at}  ${x.regra}  (valor omitido; revogar)`);
show('sobras de debug', debug, (x) => `${x.at}  ${x.regra}`);
show('conflitos', conflitos, (x) => x.at);
show('config de risco', configRisco, (x) => `${x.at}  ${x.regra}`);
show('links quebrados', linksQuebrados, (x) => `${x.at} -> ${x.link}`);
show('suspeitas', suspeitas, (x) => `${x.at}  ${x.regra}${x.entradaDoUsuario ? '  [entrada do usuario na linha]' : ''}`);
if (suspeitas.length) L('  (suspeitas nao limitam nota: verifique com o fp-check; falso positivo justificado: comentario "banca:ok" na linha)');
if (arch)
  L(`\narquitetura ...... ciclos ${(arch.ciclos || []).length}, duplicados ${(arch.duplicados || []).length}, hotspots ${(arch.hotspots || []).length}`);
if (deps)
  L(
    `supply-chain ..... sem lockfile ${(deps.semLockfile || []).length}, pinagem ${(deps.inseguras || []).length}, install scripts ${(deps.installScripts || []).length}`,
  );
imprimirFim(L, { naoVerificado, caps, outFile, t0 });
process.exit(Object.keys(caps).length ? 1 : 0);
