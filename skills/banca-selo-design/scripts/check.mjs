#!/usr/bin/env node
// Checagens automaticas da banca-selo · design. Rodar ANTES de dar nota.
//
//   node check.mjs --url http://localhost:4321 --pages /,/sobre --src src
//   node check.mjs --url index.html --src .
//
// No navegador (por pagina e largura): axe-core WCAG 2.1 AA, alvos de toque < 44 px
// (larguras <= 480), rolagem horizontal, texto cortado, foco visivel (Tab).
// No codigo (--src): cor solta fora dos tokens.
//
// Opcoes: --widths (padrao 360,1440), --tokens arq1,arq2 (arquivos onde cor solta e permitida;
//         padrao: nomes com token/theme/variables), --out <arquivo.json> (padrao out/check.json),
//         --no-src (pula o lint de codigo), --max-tab <n> (padrao 25)
//
// Saida: resumo no console + JSON. Cada falha limita a nota de um criterio a 6.
// Codigo de saida 1 se algum criterio ficou limitado.

import fs from 'node:fs';
import path from 'node:path';
import { launch, open, axeSource as loadAxe, args, list, targets, mkdir } from './_lib.mjs';

const o = args();
const axeSource = loadAxe();
const widths = list(o.widths, ['360', '1440']).map(Number);
const outFile = path.resolve(o.out && o.out !== true ? o.out : 'out/check.json');

// ---------- checagens dentro da pagina ----------
const pageChecks = (mobile) => {
  const vis = (el) => {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0;
  };
  const sel = (el) => {
    if (el.id) return '#' + el.id;
    const c = [...el.classList].slice(0, 2).join('.');
    const t = (el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    return el.tagName.toLowerCase() + (c ? '.' + c : '') + (t ? ` "${t}"` : '');
  };
  const out = { targets: [], overflow: null, clipped: [], vazando: [] };

  // rolagem real: html/body com overflow-x hidden nao rolam, mesmo com scrollWidth maior
  const iw = window.innerWidth, sw = document.documentElement.scrollWidth;
  const y = window.scrollY; window.scrollTo(100000, y); const rola = window.scrollX > 0; window.scrollTo(0, y);
  if (rola) {
    const wide = [...document.body.querySelectorAll('*')].filter((e) => vis(e) && e.getBoundingClientRect().right > iw + 1)
      .sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right).slice(0, 3).map(sel);
    out.overflow = { scrollWidth: sw, innerWidth: iw, culpados: wide };
  }

  if (mobile) {
    const q = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=checkbox],[tabindex]:not([tabindex="-1"])';
    for (const el of document.querySelectorAll(q)) {
      if (!vis(el)) continue;
      // link inline no meio de um paragrafo e excecao do WCAG 2.5.8
      if (el.tagName === 'A' && getComputedStyle(el).display === 'inline' && el.parentElement &&
          [...el.parentElement.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const r = el.getBoundingClientRect();
      if (r.right <= 0 || r.left >= iw) continue; // fora da tela (skip link escondido, menu fechado)
      if (r.width < 43.5 || r.height < 43.5) out.targets.push({ el: sel(el), w: Math.round(r.width), h: Math.round(r.height) });
    }
  }

  for (const el of document.body.querySelectorAll('*')) {
    if (!vis(el) || !el.childNodes.length) continue;
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!hasText) continue;
    const s = getComputedStyle(el), rr = el.getBoundingClientRect();
    if (rr.width <= 2 || rr.height <= 2 || s.clip !== 'auto' || s.clipPath !== 'none') continue; // .sr-only e afins
    const hid = /hidden|clip/.test(s.overflow + s.overflowX + s.overflowY);
    const ell = s.textOverflow === 'ellipsis' || s.webkitLineClamp !== 'none' && s.webkitLineClamp;
    if (hid && !ell && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2)) out.clipped.push(sel(el));
  }
  out.clipped = out.clipped.slice(0, 10);

  // texto cortado pela borda da tela: com html/body em overflow-x hidden nao ha rolagem,
  // entao o que passa da borda simplesmente some. Conteudo dentro de carrossel/rolagem propria fica de fora.
  // ignora: rolagem propria (auto/scroll), elemento fixo, ou ancestral que recorta ANTES da borda (carrossel).
  // ancestral full-width com overflow hidden corta junto com a tela -> conta como vazamento.
  const recortaAntes = (el) => { for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) { const st = getComputedStyle(a); const ov = st.overflowX + ' ' + st.overflow; if (/auto|scroll/.test(ov) || st.position === 'fixed') return true; if (/hidden|clip/.test(ov) && a.getBoundingClientRect().right < iw - 1) return true; } return false; };
  for (const el of document.body.querySelectorAll('*')) {
    if (!vis(el) || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const r = el.getBoundingClientRect();
    const dir = r.left + Math.max(r.width, el.scrollWidth); // texto pode transbordar a propria caixa (nowrap)
    if (r.left < iw - 1 && dir > iw + 1 && !recortaAntes(el)) out.vazando.push(`${sel(el)} (${Math.round(dir)}px)`);
  }
  out.vazando = out.vazando.slice(0, 10);
  return out;
};

async function focusCheck(page, max) {
  // sem transicao: senao o estilo lido logo apos o Tab ainda e o de antes do foco
  await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important}' }).catch(() => {});
  const bad = [];
  await page.evaluate(() => {
    const q = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[tabindex]:not([tabindex="-1"])';
    document.querySelectorAll(q).forEach((el, i) => {
      const s = getComputedStyle(el);
      el.dataset.ceBase = [s.outlineStyle, s.outlineWidth, s.boxShadow, s.borderColor, s.backgroundColor, s.textDecorationLine].join('|');
    });
  });
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body || el.dataset.ceBase === undefined) return null;
      const s = getComputedStyle(el);
      const ring = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
      const now = [s.outlineStyle, s.outlineWidth, s.boxShadow, s.borderColor, s.backgroundColor, s.textDecorationLine].join('|');
      const label = el.id ? '#' + el.id : el.tagName.toLowerCase() + ' "' + (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 30) + '"';
      const seen = el.dataset.ceSeen; el.dataset.ceSeen = '1';
      return { label, ok: ring || now !== el.dataset.ceBase, seen };
    });
    if (!r) continue;
    if (r.seen) break;
    if (!r.ok) bad.push(r.label);
  }
  return bad;
}

// ---------- lint de codigo ----------
function lintSource(roots, tokenFiles) {
  const exts = /\.(css|scss|sass|less|astro|vue|svelte|jsx|tsx|html)$/i;
  const skip = /^(node_modules|dist|build|out|\.git|\.next|\.astro|\.svelte-kit|coverage|vendor)$/;
  const isToken = (f) => tokenFiles.length ? tokenFiles.some((t) => path.resolve(t) === path.resolve(f)) : /token|theme|variables/i.test(path.basename(f));
  // hex so depois de ':' ',' '(' '[' '=' espaco ou aspas de valor JS; seletor (#cabeca {) e ancora (href="#cafe") ficam de fora
  const color = /(?<=[:,(\[=\s]|['"`](?=#[0-9a-f]{3,8}['"`]))#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b(?![\w-])|\b(?:rgba?|hsla?|oklch|oklab)\(\s*[\d.][^)]*\)/gi;
  const hits = [];
  // aceita pasta ou arquivo; varias entradas separadas por virgula (--src public/css/base.css,src/pages)
  const walk = (d) => {
    if (!fs.existsSync(d)) { console.error(`--src: nao achei ${d}`); return; }
    if (fs.statSync(d).isFile()) return scan(d);
    for (const n of fs.readdirSync(d, { withFileTypes: true })) {
      if (n.isDirectory()) { if (!skip.test(n.name)) walk(path.join(d, n.name)); continue; }
      scan(path.join(d, n.name));
    }
  };
  const scan = (f) => {
      if (!exts.test(f) || isToken(f)) return;
      fs.readFileSync(f, 'utf8').split(/\r?\n/).forEach((raw, i) => {
        const line = raw.replace(/\/\*.*?\*\/|<!--.*?-->/g, ''); // comentario no meio/fim da linha
        if (/^\s*--[\w-]+\s*:/.test(line)) return;               // definicao de token
        if (/\{\s*$/.test(line) || /^\s*[^:{}]*,\s*$/.test(line)) return; // linha de seletor (.a #cabeca {  /  .a, #cafe,)
        if (/^\s*(\/\/|\/\*|\*|<!--)/.test(line)) return;          // comentario
        if (/<svg|\bfill=|\bstroke=|<path|<meta\s+name="theme-color"/i.test(line)) return; // SVG inline / meta
        // ancoras e rotas: href="#cafe", to='#bed', xlink:href, data-target
        const m = [...line.matchAll(color)].filter((x) => !/(?:href|to|target|for|aria-controls)\s*=\s*['"]?$/i.test(line.slice(Math.max(0, x.index - 20), x.index))).map((x) => x[0]);
        if (m.length) hits.push({ at: `${path.relative(process.cwd(), f)}:${i + 1}`, valor: m.join(' ') });
      });
  };
  for (const r of roots) walk(r);
  return hits;
}

// ---------- execucao ----------
const browser = await launch();
const pages = [];
try {
  for (const t of targets(o)) {
    for (const w of widths) {
      const mobile = w <= 480;
      const page = await browser.newPage({ viewport: { width: w, height: mobile ? 800 : 900 }, reducedMotion: 'reduce' });
      await open(page, t.url);
      await page.addScriptTag({ content: axeSource });
      const axe = await page.evaluate(async () => {
        const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }, resultTypes: ['violations'] });
        return r.violations.map((v) => ({ id: v.id, impacto: v.impact, n: v.nodes.length, ex: v.nodes.slice(0, 3).map((x) => x.target.join(' ')) }));
      });
      const dom = await page.evaluate(pageChecks, mobile);
      const foco = w === Math.max(...widths) ? await focusCheck(page, Number(o['max-tab']) || 25) : [];
      pages.push({ pagina: t.slug, url: t.url, largura: w, axe, ...dom, focoInvisivel: foco });
      await page.close();
    }
  }
} finally { await browser.close(); }

const lint = o['no-src'] ? null : lintSource(list(o.src, ['.']).map((s) => path.resolve(s)), list(o.tokens, []));

// ---------- tetos de nota ----------
const caps = {};
const cap = (crit, motivo) => (caps[crit] ||= []).push(motivo);
for (const p of pages) {
  const tag = `${p.pagina}@${p.largura}`;
  const contrast = p.axe.filter((v) => v.id === 'color-contrast');
  const graves = p.axe.filter((v) => v.id !== 'color-contrast' && /serious|critical/.test(v.impacto));
  if (contrast.length) { cap('acessibilidade', `${tag}: contraste (${contrast[0].n} elementos)`); if (p.largura <= 480) cap('legibilidade-celular', `${tag}: contraste baixo`); }
  graves.forEach((v) => cap('acessibilidade', `${tag}: axe ${v.id} (${v.n})`));
  if (p.targets.length) { cap('acessibilidade', `${tag}: ${p.targets.length} alvos < 44 px`); cap('legibilidade-celular', `${tag}: alvos de toque pequenos`); }
  if (p.overflow) { cap('legibilidade-celular', `${tag}: rolagem horizontal (${p.overflow.scrollWidth}px > ${p.overflow.innerWidth}px)`); cap('espacamento', `${tag}: conteudo vaza da tela`); }
  if (p.clipped.length) cap('legibilidade-celular', `${tag}: ${p.clipped.length} textos cortados`);
  if (p.vazando && p.vazando.length) { cap('legibilidade-celular', `${tag}: ${p.vazando.length} textos vazando pela borda da tela`); cap('espacamento', `${tag}: conteudo passa da borda`); }
  if (p.focoInvisivel.length) cap('acessibilidade', `${tag}: ${p.focoInvisivel.length} elementos sem foco visivel`);
  if (p.focoInvisivel.length) cap('estados', `${tag}: estado de foco ausente`);
}
if (lint && lint.length) cap('consistencia', `${lint.length} cores soltas fora dos tokens`);

const report = { data: new Date().toISOString(), tetos: Object.fromEntries(Object.keys(caps).map((k) => [k, 6])), motivos: caps, paginas: pages, coresSoltas: lint };
mkdir(path.dirname(outFile));
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));

// ---------- resumo ----------
const L = (s) => console.log(s);
L('\nBANCA-SELO DESIGN — checagens automaticas\n');
for (const p of pages) {
  const ax = p.axe.length ? p.axe.map((v) => `${v.id}(${v.n})`).join(', ') : 'ok';
  L(`${p.pagina} @ ${p.largura}px`);
  L(`  axe ............ ${ax}`);
  if (p.largura <= 480) L(`  alvos < 44px ... ${p.targets.length ? p.targets.slice(0, 5).map((t) => `${t.el} ${t.w}x${t.h}`).join('; ') + (p.targets.length > 5 ? ` (+${p.targets.length - 5})` : '') : 'ok'}`);
  L(`  rolagem horiz .. ${p.overflow ? `${p.overflow.scrollWidth}px — ${p.overflow.culpados.join('; ')}` : 'ok'}`);
  L(`  texto cortado .. ${p.clipped.length ? p.clipped.slice(0, 5).join('; ') : 'ok'}`);
  L(`  vaza da tela ... ${p.vazando && p.vazando.length ? p.vazando.slice(0, 5).join('; ') : 'ok'}`);
  if (p.focoInvisivel.length || p.largura === Math.max(...widths)) L(`  foco visivel ... ${p.focoInvisivel.length ? p.focoInvisivel.slice(0, 5).join('; ') : 'ok'}`);
}
if (lint) L(`\ncores soltas ..... ${lint.length ? lint.length + '\n' + lint.slice(0, 15).map((h) => `  ${h.at}  ${h.valor}`).join('\n') + (lint.length > 15 ? `\n  (+${lint.length - 15})` : '') : 'ok'}`);
L('\nTETOS DE NOTA');
if (!Object.keys(caps).length) L('  nenhum — todas as checagens passaram');
for (const [k, v] of Object.entries(caps)) L(`  ${k} <= 6\n${v.slice(0, 4).map((m) => '    - ' + m).join('\n')}${v.length > 4 ? `\n    (+${v.length - 4})` : ''}`);
L(`\nrelatorio: ${path.relative(process.cwd(), outFile)}\n`);
process.exit(Object.keys(caps).length ? 1 : 0);
