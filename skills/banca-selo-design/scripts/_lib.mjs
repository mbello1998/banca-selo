// Utilitarios compartilhados pelos scripts da banca-selo · design.
// Dependencias vem junto em ../node_modules (playwright-core + axe-core, enxutos).
// Navegador: Chromium do Playwright -> Chrome -> Edge instalados; sem nenhum, baixa o Chromium sozinho.
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';

export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reqFrom = (base) => createRequire(path.join(base, 'noop.js'));

// So roda se node_modules/ sumiu. Com package-lock.json usa `npm ci` (versoes e hashes travados,
// sem scripts de install). No Windows o npm e .cmd e precisa de shell: o caminho vai entre aspas.
function npmInstall() {
  const ci = fs.existsSync(path.join(SKILL_DIR, 'package-lock.json'));
  console.error(`Instalando dependencias em ${SKILL_DIR} (uma vez so, npm ${ci ? 'ci' : 'install'})...`);
  const argv = [ci ? 'ci' : 'install', '--prefix', SKILL_DIR, '--no-audit', '--no-fund', '--omit=dev', '--ignore-scripts'];
  // Windows: npm.cmd so roda com shell; a linha vai montada com aspas (shell + lista de args e DEP0190)
  const r =
    process.platform === 'win32'
      ? spawnSync(['npm', ...argv].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' '), { stdio: 'inherit', shell: true, timeout: 300000 })
      : spawnSync('npm', argv, { stdio: 'inherit', timeout: 300000 });
  if (r.error) console.error(`npm falhou: ${r.error.code || r.error.message}`);
  return r.status === 0;
}

// Resolve o pacote SO no node_modules da skill (vendorizado e verificado contra o tarball do npm).
// Fronteira de confianca: nunca carrega playwright/axe do projeto avaliado nem de pasta acima.
// load=false so localiza a pasta (o axe-core vendorizado nao tem o arquivo main).
// Se faltar, roda npm ci na pasta da skill e tenta de novo.
function resolve(names, load = true, tried = false) {
  for (const n of names) {
    const dir = path.join(SKILL_DIR, 'node_modules', n);
    if (!fs.existsSync(path.join(dir, 'package.json'))) continue;
    return { mod: load ? reqFrom(SKILL_DIR)(dir) : null, dir };
  }
  if (!tried && npmInstall()) return resolve(names, load, true);
  console.error(`\nNao achei ${names.join(' / ')}. Rode: npm install --prefix "${SKILL_DIR}"\n`);
  process.exit(2);
}

export function playwright() {
  return resolve(['playwright-core', 'playwright']).mod;
}

export function axeSource() {
  const { dir } = resolve(['axe-core'], false);
  for (const f of ['axe.min.js', 'axe.js']) if (fs.existsSync(path.join(dir, f))) return fs.readFileSync(path.join(dir, f), 'utf8');
  console.error('axe-core sem axe.min.js');
  process.exit(2);
}

// Abre um navegador: Chromium do Playwright, depois Chrome, depois Edge; em ultimo caso baixa o Chromium.
export async function launch() {
  const { chromium } = playwright();
  const tries = [{}, { channel: 'chrome' }, { channel: 'msedge' }];
  const erros = [];
  for (const t of tries) {
    try {
      return await chromium.launch(t);
    } catch (e) {
      erros.push(`${t.channel || 'chromium'}: ${String(e.message).split('\n')[0]}`);
    }
  }
  console.error(`Nenhum Chromium/Chrome/Edge abriu (${erros.join(' | ')}). Baixando o Chromium do Playwright (uma vez so)...`);
  const { dir } = resolve(['playwright-core', 'playwright'], false);
  const cli = ['cli.js', 'lib/cli/cli.js'].map((f) => path.join(dir, f)).find((f) => fs.existsSync(f));
  const r = spawnSync(process.execPath, [cli, 'install', 'chromium'], { stdio: 'inherit', timeout: 600000 });
  if (r.status !== 0) {
    console.error('Nao deu para baixar o Chromium. Instale o Chrome ou o Edge e rode de novo.');
    process.exit(2);
  }
  return chromium.launch();
}

// Abre a URL e esconde barras de ferramenta de servidores de dev (Astro, Vite, Next, Nuxt, Svelte),
// que cobrem conteudo nas capturas e entram nas checagens.
const DEV_UI =
  'astro-dev-toolbar,astro-dev-overlay,vite-error-overlay,nextjs-portal,#__next-build-watcher,[data-nextjs-toast],nuxt-devtools-frame,#nuxt-devtools-container,svelte-inspector-host,#vite-plugin-checker-error-overlay';
// Os .catch(() => {}) abaixo sao de melhor esforco: pagina sem barra de dev ou sem document.fonts
// segue normal. So o goto pode falhar de verdade (a excecao sobe para quem chamou).
export async function open(page, url) {
  await page.goto(url, { waitUntil: 'networkidle', timeout: 15000 }).catch(() => page.goto(url, { waitUntil: 'load' }));
  await page.addStyleTag({ content: `${DEV_UI}{display:none!important}` }).catch(() => {});
  await page.evaluate((s) => document.querySelectorAll(s).forEach((e) => e.remove()), DEV_UI).catch(() => {});
  await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
}

// Rola a pagina inteira para disparar imagens loading="lazy" e revelacoes por scroll,
// espera as imagens (max. 4 s cada) e volta ao topo. Usar antes de captura de pagina inteira.
export async function carregarTudo(page) {
  await page
    .evaluate(async () => {
      const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
      for (let y = 0; y < document.documentElement.scrollHeight; y += Math.round(innerHeight * 0.8)) {
        scrollTo(0, y);
        await pausa(120);
      }
      scrollTo(0, document.documentElement.scrollHeight);
      await pausa(150);
      await Promise.all(
        [...document.images]
          .filter((i) => !i.complete)
          .map(
            (i) =>
              new Promise((r) => {
                i.addEventListener('load', r, { once: true });
                i.addEventListener('error', r, { once: true });
                setTimeout(r, 4000);
              }),
          ),
      );
      scrollTo(0, 0);
      await pausa(200);
    })
    .catch(() => {});
}

export function args(argv = process.argv.slice(2)) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
      o[k] = v;
    } else o._.push(a);
  }
  return o;
}

export const list = (v, def) =>
  v && v !== true
    ? String(v)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : def;

// Monta a lista de alvos: --url base + --pages /a,/b ; ou um arquivo local .html.
export function targets(o) {
  if (!o.url) {
    console.error('Informe --url (http://localhost:PORTA ou caminho de um .html).');
    process.exit(2);
  }
  let base = String(o.url);
  if (!/^[a-z]+:\/\//i.test(base)) base = pathToFileURL(path.resolve(base)).href;
  // Git Bash (MSYS) troca "/" e "/rota" por "C:/Program Files/Git/..." antes de chegar ao Node
  const unmsys = (p) => p.replace(/^[a-z]:[\\/](?:program files(?: \(x86\))?[\\/])?git[\\/]?/i, '/').replace(/\\/g, '/');
  const pages = list(o.pages, ['']).map(unmsys);
  return pages.map((p) => {
    const u = p ? new URL(p.replace(/^\//, ''), base.endsWith('/') ? base : base + '/').href : base;
    return { url: u, slug: slug(p || new URL(base).pathname) };
  });
}

export function slug(p) {
  const s = String(p)
    .replace(/\.html?$/i, '')
    .replace(/^[/\\]+|[/\\]+$/g, '')
    .split(/[/\\]/)
    .pop();
  return (s || 'home').replace(/[^a-z0-9-]+/gi, '-').toLowerCase();
}

export const mkdir = (d) => fs.mkdirSync(d, { recursive: true });

// Fundo e texto do html/body e dos primeiros blocos. Comparar claro x prefers-color-scheme: dark
// diz se a pagina tem modo escuro (ler as regras CSS falha em file:// e em folha de outro dominio).
// Roda dentro da pagina (page.evaluate).
export function coresDaPagina() {
  const els = [document.documentElement, document.body, ...document.body.querySelectorAll('main,header,section,article,p,h1,h2,button,a')].slice(0, 25);
  return els
    .map((e) => {
      const s = getComputedStyle(e);
      return s.backgroundColor + '/' + s.color;
    })
    .join('|');
}
