// Utilitarios compartilhados pelos scripts do contrato de estilo.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';

export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Resolve um pacote primeiro no projeto (cwd), depois na pasta da skill.
export function need(name) {
  for (const base of [process.cwd(), SKILL_DIR]) {
    try { return createRequire(path.join(base, 'noop.js'))(name); } catch {}
  }
  console.error(`\nFalta o pacote "${name}". Rode uma vez:\n  npm install --prefix "${SKILL_DIR}"\n  npx --prefix "${SKILL_DIR}" playwright install chromium\n`);
  process.exit(2);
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
