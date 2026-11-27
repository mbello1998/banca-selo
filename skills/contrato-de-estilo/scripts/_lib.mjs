// Utilitarios compartilhados pelos scripts do contrato de estilo.
// Dependencias vem junto em ../node_modules (playwright-core + axe-core, enxutos).
// Navegador: Chromium do Playwright -> Chrome -> Edge instalados; sem nenhum, baixa o Chromium sozinho.
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';

export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reqFrom = (base) => createRequire(path.join(base, 'noop.js'));

function npmInstall() {
  console.error(`Instalando dependencias em ${SKILL_DIR} (uma vez so)...`);
  const r = spawnSync('npm', ['install', '--prefix', SKILL_DIR, '--no-audit', '--no-fund', '--omit=dev'], { stdio: 'inherit', shell: process.platform === 'win32' });
  return r.status === 0;
}

// Resolve o primeiro pacote que existir: na pasta da skill (vendorizado) e depois no projeto.
// load=false so localiza a pasta (o axe-core vendorizado nao tem o arquivo main).
// Se nenhum existir, roda npm install na pasta da skill e tenta de novo.
function resolve(names, load = true, tried = false) {
  for (const base of [SKILL_DIR, process.cwd()]) {
    for (const n of names) {
      try {
        const r = reqFrom(base);
        const dir = path.dirname(r.resolve(n + '/package.json'));
        return { mod: load ? r(n) : null, dir };
      } catch {}
    }
  }
  if (!tried && npmInstall()) return resolve(names, load, true);
  console.error(`\nNao achei ${names.join(' / ')}. Rode: npm install --prefix "${SKILL_DIR}"\n`);
  process.exit(2);
}

export function playwright() { return resolve(['playwright-core', 'playwright']).mod; }

export function axeSource() {
  const { dir } = resolve(['axe-core'], false);
  for (const f of ['axe.min.js', 'axe.js']) if (fs.existsSync(path.join(dir, f))) return fs.readFileSync(path.join(dir, f), 'utf8');
  console.error('axe-core sem axe.min.js'); process.exit(2);
}

// Abre um navegador: Chromium do Playwright, depois Chrome, depois Edge; em ultimo caso baixa o Chromium.
export async function launch() {
  const { chromium } = playwright();
  const tries = [{}, { channel: 'chrome' }, { channel: 'msedge' }];
  for (const t of tries) { try { return await chromium.launch(t); } catch {} }
  console.error('Nenhum Chromium/Chrome/Edge encontrado. Baixando o Chromium do Playwright (uma vez so)...');
  const { dir } = resolve(['playwright-core', 'playwright'], false);
  const cli = ['cli.js', 'lib/cli/cli.js'].map((f) => path.join(dir, f)).find((f) => fs.existsSync(f));
  spawnSync(process.execPath, [cli, 'install', 'chromium'], { stdio: 'inherit' });
  return chromium.launch();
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

export const list = (v, def) => (v && v !== true ? String(v).split(',').map((s) => s.trim()).filter(Boolean) : def);

// Monta a lista de alvos: --url base + --pages /a,/b ; ou um arquivo local .html.
export function targets(o) {
  if (!o.url) { console.error('Informe --url (http://localhost:PORTA ou caminho de um .html).'); process.exit(2); }
  let base = String(o.url);
  if (!/^[a-z]+:\/\//i.test(base)) base = pathToFileURL(path.resolve(base)).href;
  const pages = list(o.pages, ['']);
  return pages.map((p) => {
    const u = p ? new URL(p.replace(/^\//, ''), base.endsWith('/') ? base : base + '/').href : base;
    return { url: u, slug: slug(p || new URL(base).pathname) };
  });
}

export function slug(p) {
  const s = String(p).replace(/\.html?$/i, '').replace(/^[/\\]+|[/\\]+$/g, '').split(/[/\\]/).pop();
  return (s || 'home').replace(/[^a-z0-9-]+/gi, '-').toLowerCase();
}

export const mkdir = (d) => fs.mkdirSync(d, { recursive: true });
