// banca:copia-sincronizada — triagem rapida do projeto e grade conservadora de pontuacao.
// Origem: banca-selo-auditoria/scripts/comum/triagem.mjs. Edite la e rode `node tools/sync-comum.mjs`.
import path from 'node:path';
import { readJson, readText } from './processo.mjs';
import { walk, SKIP_SEGREDO } from './arquivos.mjs';
import { gitInfo, ignored } from './git.mjs';
import { segredoNaLinha, TEXTO_SEGREDO } from './segredos.mjs';
import { pastasDeProjeto } from './plano.mjs';
import { SUSPEITAS_COMUNS, analisarLinha, ehCli } from './detectores.mjs';

const UI_EXT = /\.(html|css|scss|sass|less|jsx|tsx|vue|svelte|astro)$/i;
const UI_DEPS = new Set(['react', 'react-dom', 'next', 'vue', 'nuxt', 'svelte', 'astro', 'vite', 'tailwindcss', '@angular/core', 'solid-js', 'preact', 'flutter', 'react-native']);
const BACK_DEPS = new Set(['express', 'fastify', 'hono', 'koa', '@nestjs/core', 'prisma', 'drizzle-orm', 'mongoose', 'sequelize', 'typeorm', 'pg', 'mysql2', 'sqlite3', 'bullmq']);
const BACK_MANIFEST = /(^|[\\/])(pyproject\.toml|requirements\.txt|setup\.py|Pipfile|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?|composer\.json|Gemfile|[^\\/]+\.csproj)$/i;
const BACK_CODE = /\.(py|go|rs|java|kt|cs|php|rb|m?[jt]s)$/i;
const TOKEN_FILE = /token|theme|variable/i;
const COR_SOLTA = /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b|(?:rgba?|hsla?|oklch)\([^)]+\)/gi;

const temProp = (obj, set) => obj && Object.keys(obj).some((k) => set.has(k));

export function analisarProjeto(raiz = '.') {
  const prev = process.cwd();
  if (path.resolve(raiz) !== path.resolve(prev)) process.chdir(raiz);
  try {
    const arquivos = walk(['.']);
    const pastas = pastasDeProjeto();
    const ign = gitInfo('HEAD') ? ignored(arquivos) : new Set();
    const uiFiles = [];
    const backFiles = [];
    let temCli = false;
    let temBackManifest = false;
    let uiPorDep = false;
    let backPorDep = false;
    let temTestScript = false;

    for (const d of pastas) {
      const pkg = readJson(path.join(d, 'package.json'));
      if (!pkg) continue;
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      if (temProp(deps, UI_DEPS)) uiPorDep = true;
      if (temProp(deps, BACK_DEPS)) backPorDep = true;
      if (pkg.scripts && pkg.scripts.test && !/no test specified/.test(pkg.scripts.test)) temTestScript = true;
    }

    for (const f of arquivos) {
      if (UI_EXT.test(f)) uiFiles.push(f);
      if (BACK_MANIFEST.test(f)) temBackManifest = true;
    }

    const pontosFront = [];
    const pontosBack = [];
    const pontosAudit = [];
    let segredos = 0;
    let envExposto = 0;
    let coresSoltas = 0;
    let imgSemDim = 0;
    let fontePequena = 0;
    let semViewport = 0;
    let suspeitasBack = 0;
    let debugBack = 0;
    let dockerSemUser = 0;

    for (const f of arquivos) {
      const bn = path.basename(f);
      const ignorado = ign.has(f);
      if (!ignorado && /^(\.env(\.[\w.-]+)?|[^\\/]+\.env|token\.json|credentials?\.json|[^\\/]*\.pem|id_rsa)$/i.test(bn) && !/example|sample|template/i.test(bn)) {
        envExposto++;
        pontosAudit.push(`arquivo sensivel: ${f}`);
      }
      if (/^Dockerfile/i.test(bn)) {
        const txt = readText(f);
        if (!/^\s*USER\s+/m.test(txt)) {
          dockerSemUser++;
          pontosAudit.push(`docker sem USER: ${f}`);
        }
        if (/:\s*latest\b/i.test(txt)) pontosAudit.push(`docker tag :latest: ${f}`);
      }
      if (UI_EXT.test(f)) {
        const txt = readText(f);
        if (/\.html$/i.test(f)) {
          if (!/<meta[^>]+name=["']viewport["']/i.test(txt)) {
            semViewport++;
            pontosFront.push(`sem meta viewport: ${f}`);
          }
          const imgs = txt.match(/<img\b[^>]*>/gi) || [];
          for (const im of imgs) {
            if (!/\bwidth=|\bheight=|\baspect-ratio\b/i.test(im)) {
              imgSemDim++;
              if (pontosFront.length < 15) pontosFront.push(`img sem width/height: ${f}`);
            }
          }
        }
        if (/\.(css|scss|jsx|tsx|vue|svelte)$/i.test(f) && !TOKEN_FILE.test(f)) {
          const semVar = txt.replace(/--[\w-]+\s*:[^;]+;/g, '');
          const mCor = semVar.match(COR_SOLTA);
          if (mCor && mCor.length) {
            coresSoltas += mCor.length;
            if (pontosFront.length < 15) pontosFront.push(`${mCor.length} cor(es) solta(s) fora de tokens: ${f}`);
          }
          const mFont = txt.match(/font-size\s*:\s*(\d+(?:\.\d+)?)px/gi) || [];
          for (const mf of mFont) {
            const px = parseFloat(mf.replace(/[^\d.]/g, ''));
            if (px > 0 && px < 14) {
              fontePequena++;
              if (pontosFront.length < 15) pontosFront.push(`fonte ${px}px (< 14px): ${f}`);
            }
          }
        }
      }
      if (TEXTO_SEGREDO.test(f) || BACK_CODE.test(f) || UI_EXT.test(f)) {
        const txt = readText(f);
        const lines = txt.split(/\r?\n/);
        const cli = ehCli(f, txt);
        if (cli) temCli = true;
        const ehBack =
          BACK_CODE.test(f) &&
          !UI_EXT.test(f) &&
          (/\b(express|fastify|hono|flask|fastapi|django|gin|http\.ListenAndServe|createServer|app\.(get|post|put|delete)|router\.)\b/i.test(txt) ||
            /(server|api|routes?|controllers?|services?|worker)\b/i.test(f));
        if (ehBack) backFiles.push(f);
        for (let i = 0; i < lines.length; i++) {
          const l = lines[i];
          if (!ignorado && segredoNaLinha(l)) {
            segredos++;
            const msg = `segredo exposto: ${f}:${i + 1}`;
            pontosAudit.push(msg);
            pontosBack.push(msg);
          }
          if (/^(<{7}|={7}|>{7})/.test(l)) {
            pontosAudit.push(`conflito de merge: ${f}:${i + 1}`);
            pontosBack.push(`conflito de merge: ${f}:${i + 1}`);
          }
          if (ehBack || (!UI_EXT.test(f) && BACK_CODE.test(f) && !/test/i.test(f))) {
            const ach = { segredos: [], conflitos: [], debug: [], suspeitas: [] };
            analisarLinha(l, `${f}:${i + 1}`, { f, ehTeste: false, ehC: cli, regras: SUSPEITAS_COMUNS, pularNoTeste: /a^/ }, ach);
            if (ach.debug.length) {
              debugBack++;
              if (pontosBack.length < 15) pontosBack.push(`sobra de debug: ${f}:${i + 1}`);
            }
            for (const s of ach.suspeitas) {
              suspeitasBack++;
              if (pontosBack.length < 15) pontosBack.push(`${s.regra}: ${f}:${i + 1}`);
            }
          }
        }
      }
    }

    const extraSeg = walk(['.'], { skip: SKIP_SEGREDO }).filter((f) => !arquivos.includes(f));
    const ignExtra = gitInfo('HEAD') ? ignored(extraSeg) : new Set();
    for (const f of extraSeg) {
      if (ignExtra.has(f) || !TEXTO_SEGREDO.test(f)) continue;
      const lines = readText(f).split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (segredoNaLinha(lines[i])) {
          segredos++;
          const msg = `segredo em pasta de build/bin: ${f}:${i + 1}`;
          pontosAudit.push(msg);
          pontosBack.push(msg);
        }
      }
    }

    const temPkg = pastas.some((d) => Boolean(readJson(path.join(d, 'package.json'))));
    const temTestes = temTestScript || arquivos.some((f) => /test|spec/i.test(f));
    const temLock = arquivos.some((f) => /^(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|uv\.lock|poetry\.lock|go\.sum|Cargo\.lock|composer\.lock|Gemfile\.lock)$/i.test(path.basename(f)));
    if ((temPkg || temBackManifest) && !temTestes) pontosBack.push('nenhum script ou arquivo de teste detectado');
    if ((temPkg || temBackManifest) && !temLock) pontosAudit.push('manifesto sem lockfile detectado');

    const temFront = uiPorDep || uiFiles.length > 0;
    const temBack = backPorDep || backFiles.length > 0 || (temBackManifest && !temFront);
    const perfil = temFront && temBack ? 'fullstack' : temFront ? 'frontend' : temBack ? 'backend' : 'geral';
    const sugestao =
      perfil === 'fullstack' ? ['design', 'backend', 'auditoria'] : perfil === 'frontend' ? ['design', 'auditoria'] : perfil === 'backend' ? ['backend', 'auditoria'] : ['auditoria', 'backend'];

    return {
      perfil,
      sugestao,
      sinais: {
        uiArquivos: uiFiles.length,
        backArquivos: backFiles.length,
        pastas: pastas.length,
        temTestes,
        temLock,
        temCli,
      },
      contagens: { segredos, envExposto, coresSoltas, imgSemDim, fontePequena, semViewport, suspeitasBack, debugBack, dockerSemUser },
      achados: {
        design: [...new Set(pontosFront)].slice(0, 12),
        backend: [...new Set(pontosBack)].slice(0, 12),
        auditoria: [...new Set(pontosAudit)].slice(0, 12),
      },
    };
  } finally {
    if (path.resolve(raiz) !== path.resolve(prev)) process.chdir(prev);
  }
}

export const PILARES_VALIDOS = new Set(['design', 'backend', 'auditoria']);

export function gerarGrade(pilar, analise) {
  if (!PILARES_VALIDOS.has(pilar)) throw new Error(`pilar invalido: ${pilar}. Use design, backend ou auditoria`);
  const c = analise.contagens;
  const s = analise.sinais;
  if (pilar === 'design') {
    const leg = c.fontePequena > 0 || c.semViewport > 0 ? '4-6' : '~7';
    const cons = c.coresSoltas > 0 ? '5-6' : '~7';
    const acess = c.semViewport > 0 ? '5-6' : '~7';
    const desemp = c.imgSemDim > 0 ? '5-6' : 'nao medido';
    return {
      pilar,
      pontosRuins: analise.achados.design,
      grade: [
        { criterio: 'legibilidade-celular', motivo: c.fontePequena ? `${c.fontePequena} fonte(s) < 14px` : 'sem corte estatico', estimativa: leg, alvo: '8' },
        { criterio: 'consistencia', motivo: c.coresSoltas ? `${c.coresSoltas} cor(es) solta(s)` : 'sem cor solta obvia', estimativa: cons, alvo: '8-9' },
        { criterio: 'acessibilidade', motivo: c.semViewport ? 'falta meta viewport' : 'requer axe no navegador', estimativa: acess, alvo: '8' },
        { criterio: 'desempenho', motivo: c.imgSemDim ? `${c.imgSemDim} img sem dimensao` : 'nao medido na triagem', estimativa: desemp, alvo: '8+' },
      ],
    };
  }
  if (pilar === 'backend') {
    const seg = c.segredos > 0 || c.envExposto > 0 ? '4' : c.suspeitasBack > 0 ? '5-6' : '~7';
    const corr = !s.temTestes ? '4-6' : '~7';
    const obs = c.debugBack > 0 ? '5-6' : '~7';
    return {
      pilar,
      pontosRuins: analise.achados.backend,
      grade: [
        { criterio: 'seguranca', motivo: c.segredos || c.envExposto ? 'segredo/credencial exposta' : c.suspeitasBack ? `${c.suspeitasBack} suspeita(s) estatica(s)` : 'sem segredo obvio', estimativa: seg, alvo: '8' },
        { criterio: 'correcao', motivo: !s.temTestes ? 'sem testes configurados' : 'testes existem (nao rodados)', estimativa: corr, alvo: '8' },
        { criterio: 'observabilidade', motivo: c.debugBack ? `${c.debugBack} sobra(s) de debug` : 'requer bench --log', estimativa: obs, alvo: '8-9' },
        { criterio: 'desempenho', motivo: 'nao medido na triagem (requer bench)', estimativa: 'nao medido', alvo: '8+' },
      ],
    };
  }
  const segA = c.segredos > 0 || c.envExposto > 0 ? '4' : c.dockerSemUser > 0 ? '5-6' : '~7';
  const supA = !s.temLock ? '5-6' : '~7';
  const cobA = !s.temTestes ? '4-6' : '~7';
  return {
    pilar: 'auditoria',
    pontosRuins: analise.achados.auditoria,
    grade: [
      { criterio: 'seguranca', motivo: c.segredos || c.envExposto ? 'segredo/.env exposto' : c.dockerSemUser ? 'Docker sem USER' : 'sem segredo obvio', estimativa: segA, alvo: '8' },
      { criterio: 'supply-chain', motivo: !s.temLock ? 'manifesto sem lockfile' : 'lockfile presente (audit offline)', estimativa: supA, alvo: '8' },
      { criterio: 'cobertura-verificacao', motivo: !s.temTestes ? 'sem testes detectados' : 'suite nao executada na triagem', estimativa: cobA, alvo: '8' },
      { criterio: 'arquitetura', motivo: 'nao medido na triagem (requer arch.mjs)', estimativa: 'nao medido', alvo: '8+' },
    ],
  };
}
