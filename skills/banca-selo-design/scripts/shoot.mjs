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
//         --wait <ms> espera extra depois do load (padrao 300), --viewport-only,
//         --no-squint (sem a miniatura borrada), --dark / --no-dark (captura no modo escuro;
//         padrao: so se a pagina tem estilo escuro)
//
// Tambem gera: out/<label>/squint/ (primeira dobra borrada, teste de hierarquia) e, no --compare,
// out/compare/*.diff.png + diff.json (% de pixels que mudaram: pega mudanca nao pedida)
//
// Estados (erro, vazio, menu aberto...): --click <seletor> clica antes de capturar e
// --estado <nome> entra no nome do arquivo: out/<label>/<pagina>--<estado>-<largura>.png
//   node shoot.mjs --url http://localhost:4321 --pages /contato --click "form button[type=submit]" --estado erro

import fs from 'node:fs';
import path from 'node:path';
import { launch, open, carregarTudo, args, list, targets, mkdir, coresDaPagina } from './_lib.mjs';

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
        const page = await browser.newPage({
          viewport: { width: w, height: w <= 480 ? 800 : 900 },
          deviceScaleFactor: w <= 480 ? 2 : 1,
          reducedMotion: 'reduce',
        });
        await open(page, t.url);
        await carregarTudo(page);
        if (o.click && o.click !== true) {
          await page
            .click(String(o.click), { timeout: 5000 })
            .catch((e) => console.error(`--click falhou em ${t.url}: ${e.message.split(String.fromCharCode(10))[0]}`));
          await page.waitForTimeout(500);
        }
        await page.waitForTimeout(Number(o.wait) || 300);
        const estado = o.estado && o.estado !== true ? `--${o.estado}` : '';
        const f = path.join(dir, `${t.slug}${estado}-${w}.png`);
        await page.screenshot({ path: f, fullPage: !o['viewport-only'] });
        files.push(f);
        const maior = w === Math.max(...widths);
        const coresClaro = maior ? await page.evaluate(coresDaPagina) : null;
        // teste da miniatura borrada: so a primeira dobra, desfocada - o ponto focal e a acao
        // principal tem que aparecer sem ler nenhum texto (hierarquia, ancora 10 da rubrica)
        if (maior && !o['no-squint']) {
          mkdir(path.join(dir, 'squint'));
          await page.evaluate(() => scrollTo(0, 0));
          await page.addStyleTag({ content: 'html{filter:blur(7px) saturate(1.1)!important}' });
          const fs2 = path.join(dir, 'squint', `${t.slug}${estado}-${w}.png`);
          await page.screenshot({ path: fs2 });
          files.push(fs2);
        }
        await page.close();
        // modo escuro: so captura se a pagina muda de cor em prefers-color-scheme: dark (ou --dark)
        if (maior && !estado && !o['no-dark']) {
          const pd = await browser.newPage({ viewport: { width: w, height: 900 }, reducedMotion: 'reduce', colorScheme: 'dark' });
          await open(pd, t.url);
          if (o.dark || (await pd.evaluate(coresDaPagina)) !== coresClaro) {
            await carregarTudo(pd);
            await pd.waitForTimeout(Number(o.wait) || 300);
            const fd = path.join(dir, `${t.slug}--escuro-${w}.png`);
            await pd.screenshot({ path: fd, fullPage: !o['viewport-only'] });
            files.push(fd);
          }
          await pd.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  console.log(`${files.length} capturas em ${dir}`);
  files.forEach((f) => console.log('  ' + path.relative(process.cwd(), f)));
}

async function compare() {
  const pos = o.compare !== true ? [o.compare, ...o._] : o._;
  const A = path.resolve(pos[0] || path.join(OUT, 'before')),
    B = path.resolve(pos[1] || path.join(OUT, 'after'));
  const dir = path.join(OUT, 'compare');
  mkdir(dir);
  const names = fs.readdirSync(B).filter((n) => n.endsWith('.png') && fs.existsSync(path.join(A, n)));
  if (!names.length) {
    console.error(`Nenhuma captura com o mesmo nome em ${A} e ${B}.`);
    process.exit(2);
  }
  const uri = (f) => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
  const resumo = {};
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
        const im = [...document.images],
          k = Math.min(1, 900 / Math.max(...im.map((i) => i.naturalWidth)));
        im.forEach((i) => {
          i.style.maxWidth = 'none';
          i.style.width = i.naturalWidth * k + 'px';
        });
      });
      const f = path.join(dir, n);
      await page.locator('body').screenshot({ path: f });
      // diff visual: % de pixels que mudaram (na mesma escala) + mapa em vermelho.
      // Tela que nao era pra mudar e mudou = mudanca nao pedida.
      const d = await page.evaluate(async () => {
        const [a, b] = [...document.images];
        const W = Math.min(a.naturalWidth, b.naturalWidth),
          H = Math.min(a.naturalHeight, b.naturalHeight);
        const cv = (img) => {
          const c = document.createElement('canvas');
          c.width = W;
          c.height = H;
          const x = c.getContext('2d');
          x.drawImage(img, 0, 0);
          return x.getImageData(0, 0, W, H);
        };
        const A = cv(a),
          B = cv(b),
          out = new ImageData(W, H);
        let mud = 0;
        for (let i = 0; i < A.data.length; i += 4) {
          const dif = Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]);
          const g = (B.data[i] + B.data[i + 1] + B.data[i + 2]) / 3;
          if (dif > 48) {
            mud++;
            out.data.set([230, 40, 40, 255], i);
          } else out.data.set([g, g, g, 70], i);
        }
        const c = document.createElement('canvas');
        c.width = W;
        c.height = H;
        c.getContext('2d').putImageData(out, 0, 0);
        return {
          pct: Math.round((mud / (W * H)) * 1000) / 10,
          alturaAntes: a.naturalHeight,
          alturaDepois: b.naturalHeight,
          png: c.toDataURL('image/png').split(',')[1],
        };
      });
      fs.writeFileSync(path.join(dir, n.replace(/\.png$/, '.diff.png')), Buffer.from(d.png, 'base64'));
      resumo[n] = { mudouPct: d.pct, alturaAntes: d.alturaAntes, alturaDepois: d.alturaDepois };
      await page.close();
      console.log(
        `  ${path.relative(process.cwd(), f)}  ${d.pct}% dos pixels mudaram${d.alturaAntes !== d.alturaDepois ? ` (altura ${d.alturaAntes} -> ${d.alturaDepois}px)` : ''}`,
      );
    }
  } finally {
    await browser.close();
  }
  fs.writeFileSync(path.join(dir, 'diff.json'), JSON.stringify(resumo, null, 2));
  console.log(`${names.length} comparacoes em ${dir} (diff visual em *.diff.png e diff.json)`);
}

// falha de execucao: codigo 2 e mensagem curta (1 linha), igual ao check.mjs
(o.compare ? compare() : shoot()).catch((e) => {
  console.error(`\nshoot.mjs: ${String((e && e.message) || e).split('\n')[0]}\n`);
  process.exit(2);
});
