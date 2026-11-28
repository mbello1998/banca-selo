#!/usr/bin/env node
// Captura de telas da banca-selo · design.
//
// Capturar:
//   node shoot.mjs --url http://localhost:4321 --pages /,/sobre --label before
//   node shoot.mjs --url index.html --label after --widths 360,1440
//   -> out/<label>/<pagina>-<largura>.png (pagina inteira)
//
// Comparar (lado a lado, antes | depois):
//   node shoot.mjs --compare out/before out/after
//   -> out/compare/<pagina>-<largura>.png
//
// Opcoes: --out <pasta> (padrao out), --widths (padrao 360,768,1440),
//         --wait <ms> espera extra depois do load (padrao 300), --viewport-only
//
// Estados (erro, vazio, menu aberto...): --click <seletor> clica antes de capturar e
// --estado <nome> entra no nome do arquivo: out/<label>/<pagina>--<estado>-<largura>.png
//   node shoot.mjs --url http://localhost:4321 --pages /contato --click "form button[type=submit]" --estado erro

import fs from 'node:fs';
import path from 'node:path';
import { launch, open, carregarTudo, args, list, targets, mkdir } from './_lib.mjs';

const o = args();
const OUT = path.resolve(o.out && o.out !== true ? o.out : 'out');

async function shoot() {
  const label = o.label && o.label !== true ? o.label : 'after';
  const widths = list(o.widths, ['360', '768', '1440']).map(Number);
  const dir = path.join(OUT, label);
  mkdir(dir);
  const browser = await launch();
  const files = [];
  try {
    for (const t of targets(o)) {
      for (const w of widths) {
        const page = await browser.newPage({ viewport: { width: w, height: w <= 480 ? 800 : 900 }, deviceScaleFactor: w <= 480 ? 2 : 1, reducedMotion: 'reduce' });
        await open(page, t.url);
        await carregarTudo(page);
        if (o.click && o.click !== true) {
          await page.click(String(o.click), { timeout: 5000 }).catch((e) => console.error(`--click falhou em ${t.url}: ${e.message.split(String.fromCharCode(10))[0]}`));
          await page.waitForTimeout(500);
        }
        await page.waitForTimeout(Number(o.wait) || 300);
        const estado = o.estado && o.estado !== true ? `--${o.estado}` : '';
        const f = path.join(dir, `${t.slug}${estado}-${w}.png`);
        await page.screenshot({ path: f, fullPage: !o['viewport-only'] });
        files.push(f);
        await page.close();
      }
    }
  } finally { await browser.close(); }
  console.log(`${files.length} capturas em ${dir}`);
  files.forEach((f) => console.log('  ' + path.relative(process.cwd(), f)));
}

async function compare() {
  const pos = o.compare !== true ? [o.compare, ...o._] : o._;
  const A = path.resolve(pos[0] || path.join(OUT, 'before')), B = path.resolve(pos[1] || path.join(OUT, 'after'));
  const dir = path.join(OUT, 'compare');
  mkdir(dir);
  const names = fs.readdirSync(B).filter((n) => n.endsWith('.png') && fs.existsSync(path.join(A, n)));
  if (!names.length) { console.error(`Nenhuma captura com o mesmo nome em ${A} e ${B}.`); process.exit(1); }
  const uri = (f) => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
  const browser = await launch();
  try {
    for (const n of names) {
      const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
      await page.setContent(`<!doctype html><style>
        body{margin:0;background:#16161a;font:600 14px system-ui;color:#eee;display:flex;gap:24px;padding:24px;align-items:flex-start;width:max-content}
        figure{margin:0} figcaption{margin:0 0 10px;letter-spacing:.08em;text-transform:uppercase;opacity:.7}
        img{display:block;max-width:900px;box-shadow:0 0 0 1px #333}</style>
        <figure><figcaption>Antes · ${n}</figcaption><img src="${uri(path.join(A, n))}"></figure>
        <figure><figcaption>Depois · ${n}</figcaption><img src="${uri(path.join(B, n))}"></figure>`);
      await page.waitForLoadState('load');
      // mesma escala nos dois lados: se o "antes" vazava da tela, ele aparece mais largo
      await page.evaluate(() => {
        const im = [...document.images], k = Math.min(1, 900 / Math.max(...im.map((i) => i.naturalWidth)));
        im.forEach((i) => { i.style.maxWidth = 'none'; i.style.width = i.naturalWidth * k + 'px'; });
      });
      const f = path.join(dir, n);
      await page.locator('body').screenshot({ path: f });
      await page.close();
      console.log('  ' + path.relative(process.cwd(), f));
    }
  } finally { await browser.close(); }
  console.log(`${names.length} comparacoes em ${dir}`);
}

(o.compare ? compare() : shoot()).catch((e) => { console.error(e.message || e); process.exit(1); });
