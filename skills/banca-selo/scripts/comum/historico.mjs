// banca:copia-sincronizada — snapshots, backup seguro e GUIA.md comparativo em out/historico/.
// Origem: banca-selo-auditoria/scripts/comum/historico.mjs. Edite la e rode `node tools/sync-comum.mjs`.
import fs from 'node:fs';
import path from 'node:path';
import { mkdir, readJson } from './processo.mjs';
import { git, gitInfo } from './git.mjs';
import { segredoNaLinha } from './segredos.mjs';

const ARQUIVO_SENSIVEL =
  /(^|[\\/])(\.env(\.[\w.-]+)?|[^\\/]+\.env|client_secret[^\\/]*\.json|credentials?\.json|service[-_]?account[^\\/]*\.json|token\.json|[^\\/]*\.pem|[^\\/]*\.p12|[^\\/]*\.pfx|id_(rsa|ed25519|ecdsa)|\.npmrc|\.pypirc|cookies\.txt|\.netrc|settings\.local\.json|terraform\.tfstate(\.backup)?)$/i;
const PASTA_IGNORADA = /(^|[\\/])(node_modules|\.git|out|dist|build|target|\.venv|venv)([\\/]|$)/i;

const dentroDoCwd = (p) => {
  if (!p || path.isAbsolute(p)) return null;
  const rel = path.relative(process.cwd(), path.resolve(p));
  return !rel || rel.startsWith('..') || path.isAbsolute(rel) ? null : rel.replace(/\\/g, '/');
};

const ehSeguroParaBackup = (rel) => {
  const norm = dentroDoCwd(rel);
  if (!norm || PASTA_IGNORADA.test(norm) || ARQUIVO_SENSIVEL.test(norm)) return false;
  if (!fs.existsSync(norm) || fs.statSync(norm).isDirectory() || fs.statSync(norm).size > 262144) return false;
  try {
    const txt = fs.readFileSync(norm, 'utf8');
    return !txt.split(/\r?\n/).some((l) => segredoNaLinha(l));
  } catch {
    return false; // banca:ok arquivo binario ou ilegivel fica fora do backup textual
  }
};

const limparPatch = (patch) =>
  patch
    .split(/\r?\n/)
    .map((l) => (/^[+-]/.test(l) && !/^[+-]{3}\s/.test(l) && segredoNaLinha(l.slice(1)) ? `${l[0]}[linha omitida: contem segredo]` : l))
    .join('\n');

const stamp = () => {
  const d = new Date();
  const p = (n, l = 2) => String(n).padStart(l, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${p(d.getMilliseconds(), 3)}`;
};

export function normalizarEntrada(entrada) {
  if (!entrada || typeof entrada !== 'object') return { pilar: 'banca', grade: [], pontosRuins: [], tetos: {}, naoCoberto: [] };
  if (entrada.pilar && Array.isArray(entrada.grade)) {
    return {
      pilar: entrada.pilar,
      grade: entrada.grade,
      pontosRuins: Array.isArray(entrada.pontosRuins) ? entrada.pontosRuins : [],
      tetos: entrada.tetos || {},
      naoCoberto: Array.isArray(entrada.naoCoberto) ? entrada.naoCoberto : [],
    };
  }
  // Converte relatorios nativos (check.json, check-backend.json, audit.json)
  const tetos = entrada.tetos || {};
  const motivos = entrada.motivos || {};
  const pilar = Array.isArray(entrada.paginas) ? 'design' : entrada.escala ? 'auditoria' : 'backend';
  const pontosRuins = [];
  for (const [k, lista] of Object.entries(motivos)) {
    for (const m of Array.isArray(lista) ? lista : []) pontosRuins.push(`${k}: ${m}`);
  }
  for (const s of entrada.segredos || []) pontosRuins.push(`segredo: ${s.at} (${s.regra})`);
  for (const s of entrada.sensiveis || []) pontosRuins.push(`arquivo sensivel: ${s}`);
  for (const d of entrada.debug || []) pontosRuins.push(`debug: ${d.at || d}`);
  for (const c of entrada.conflitos || []) pontosRuins.push(`conflito: ${c.at || c}`);
  const grade = Object.entries(tetos).map(([criterio, teto]) => ({
    criterio,
    estimativa: `<=${teto}`,
    alvo: '8',
  }));
  return {
    pilar,
    grade,
    pontosRuins: [...new Set(pontosRuins)],
    tetos,
    naoCoberto: Array.isArray(entrada.naoCoberto) ? entrada.naoCoberto : Array.isArray(entrada.naoVerificado) ? entrada.naoVerificado : [],
  };
}

export function salvarHistorico({ entrada, arquivos = [], outDir = 'out/historico' }) {
  const baseDir = path.resolve(outDir);
  mkdir(baseDir);
  const anteriores = fs
    .readdirSync(baseDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(baseDir, d.name, 'resumo.json')))
    .map((d) => d.name)
    .sort();
  const prevNome = anteriores.length ? anteriores[anteriores.length - 1] : null;
  const anterior = prevNome ? readJson(path.join(baseDir, prevNome, 'resumo.json')) : null;

  const normEntrada = normalizarEntrada(entrada);
  const pilar = normEntrada.pilar;
  let id = `${stamp()}-${pilar}`;
  while (fs.existsSync(path.join(baseDir, id))) id += 'a';
  const snapDir = path.join(baseDir, id);
  const bkpDir = path.join(snapDir, 'backup');
  mkdir(bkpDir);

  const atual = {
    id,
    data: new Date().toISOString(),
    ...normEntrada,
  };
  fs.writeFileSync(path.join(snapDir, 'resumo.json'), JSON.stringify(atual, null, 2));

  // Backup seguro: ref git + diff filtrado + arquivos tocados (sem segredos, sem node_modules, sem traversal)
  const info = gitInfo('HEAD');
  const copiados = [];
  if (info) {
    const head = git(['rev-parse', 'HEAD']).stdout.trim();
    const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim();
    fs.writeFileSync(path.join(bkpDir, 'git-ref.txt'), `branch: ${branch}\nhead: ${head || 'sem-commit'}\n`);
    if (head) {
      const patch = git(['diff', 'HEAD', '--', '.', ':!*.env', ':!*secret*', ':!*token*']).stdout;
      if (patch) fs.writeFileSync(path.join(bkpDir, 'diff.patch'), limparPatch(patch));
    }
  }
  const candidatos = arquivos.length
    ? arquivos
    : info
      ? git(['status', '--porcelain', '-u'])
          .stdout.split(/\r?\n/)
          .filter(Boolean)
          .map((l) => {
            const p = l.slice(3).trim();
            return p.includes(' -> ') ? p.split(' -> ').pop().trim() : p;
          })
      : [];
  for (const rel of candidatos.slice(0, 30)) {
    const norm = dentroDoCwd(rel);
    if (!norm || !ehSeguroParaBackup(norm)) continue;
    const dst = path.join(bkpDir, norm);
    mkdir(path.dirname(dst));
    fs.copyFileSync(norm, dst);
    copiados.push(norm);
  }

  // Comparacao com a verificacao anterior
  const prevSet = new Set(anterior ? anterior.pontosRuins || [] : []);
  const curSet = new Set(atual.pontosRuins);
  const saiu = [...prevSet].filter((x) => !curSet.has(x));
  const entrou = [...curSet].filter((x) => !prevSet.has(x));
  const permanece = [...curSet].filter((x) => prevSet.has(x));
  const prevNotas = new Map((anterior ? anterior.grade || [] : []).map((g) => [g.criterio, g.estimativa]));

  const linhasGuia = [
    '# Guia de verificações — banca-selo',
    '',
    `- **Última verificação:** \`${id}\` (${atual.data})`,
    prevNome ? `- **Comparado com:** \`${prevNome}\`` : '- **Comparado com:** primeira verificação registrada',
    `- **Backup seguro salvo em:** \`${path.relative(process.cwd(), bkpDir).replace(/\\/g, '/')}\` (${copiados.length} arquivo(s) copiado(s), sem \`.env\`/\`node_modules\`)`,
    '',
    '## Evolução da grade',
    '',
    '| Critério | Anterior | Atual | Alvo realista |',
    '|---|---|---|---|',
    ...atual.grade.map((g) => `| ${g.criterio} | ${prevNotas.get(g.criterio) || '—'} | ${g.estimativa} | ${g.alvo} |`),
    '',
    '## O que saiu (resolvido)',
    ...(saiu.length ? saiu.map((x) => `- ${x}`) : ['- Nada removido desde a última verificação.']),
    '',
    '## O que entrou (novo)',
    ...(entrou.length ? entrou.map((x) => `- ${x}`) : ['- Nenhum ponto novo adicionado.']),
    '',
    '## O que permanece',
    ...(permanece.length ? permanece.map((x) => `- ${x}`) : ['- Nenhuma pendência repetida.']),
    '',
    '## Snapshots salvos',
    ...[...anteriores, id].map((s) => `- \`${s}\``),
    '',
  ];
  fs.writeFileSync(path.join(baseDir, 'GUIA.md'), linhasGuia.join('\n'));
  return { id, prevNome, saiu, entrou, permanece, copiados, guia: path.join(baseDir, 'GUIA.md') };
}
