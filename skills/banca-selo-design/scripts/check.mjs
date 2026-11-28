#!/usr/bin/env node
// Checagens automaticas da banca-selo · design. Rodar ANTES de dar nota.
//
//   node check.mjs --url http://localhost:4321 --pages /,/sobre --src src
//   node check.mjs --url index.html --src .
//
// No navegador (por pagina e largura): axe-core WCAG 2.2 AA (boas praticas como suspeita), alvos de toque < 44 px
// (larguras <= 480), rolagem horizontal, texto cortado, foco visivel (Tab), tipografia do texto corrido,
// reflow em 320 px (WCAG 1.4.10) e contraste no modo escuro (se a pagina tem estilo escuro, ou --dark).
// No codigo (--src): cor solta fora dos tokens.
//
// Opcoes: --widths (padrao 360,1440), --tokens arq1,arq2 (arquivos onde cor solta e permitida;
//         padrao: nomes com token/theme/variables), --out <arquivo.json> (padrao out/check.json),
//         --no-src (pula o lint de codigo), --max-tab <n> (padrao 25), --dark / --no-dark, --no-reflow
//
// Saida: resumo no console + JSON. Cada falha limita a nota de um criterio a 6.
// Codigo de saida 1 se algum criterio ficou limitado.

import fs from 'node:fs';
import path from 'node:path';
import { launch, open, axeSource as loadAxe, args, list, targets, mkdir, coresDaPagina } from './_lib.mjs';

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

  // tipografia do texto corrido (paragrafos, itens de lista, celulas): tamanho, entrelinha e
  // caracteres por linha. Corpo < 14 px no celular e teto; o resto vai como suspeita.
  out.tipografia = { pequeno: [], quase: [], entrelinha: [], longa: [], amostras: 0 };
  for (const el of document.body.querySelectorAll('p,li,dd,blockquote,td,figcaption,label')) {
    if (!vis(el)) continue;
    const txt = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim();
    if (txt.length < 40) continue; // so texto de leitura, nao rotulo curto
    out.tipografia.amostras++;
    const s = getComputedStyle(el), fs = parseFloat(s.fontSize), lh = s.lineHeight === 'normal' ? fs * 1.2 : parseFloat(s.lineHeight);
    const cpl = Math.round(el.getBoundingClientRect().width / (fs * 0.5)); // ~0,5 em por caractere
    const id = `${sel(el)} ${Math.round(fs)}px`;
    if (mobile && fs < 14) out.tipografia.pequeno.push(id);
    else if (mobile && fs < 16) out.tipografia.quase.push(id);
    if (lh / fs < 1.3) out.tipografia.entrelinha.push(`${sel(el)} ${(lh / fs).toFixed(2)}`);
    if (!mobile && cpl > 90) out.tipografia.longa.push(`${sel(el)} ~${cpl} car./linha`);
  }
  for (const k of ['pequeno', 'quase', 'entrelinha', 'longa']) out.tipografia[k] = out.tipografia[k].slice(0, 8);

  return out;
};

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const runAxe = (page, only) => page.evaluate(async ({ tags, only }) => {
  const opts = only ? { runOnly: { type: 'rule', values: only }, resultTypes: ['violations'] } : { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] };
  const r = await window.axe.run(document, opts);
  return r.violations.map((v) => ({ id: v.id, impacto: v.impact, n: v.nodes.length, wcag: v.tags.some((t) => /^wcag/.test(t)), ex: v.nodes.slice(0, 3).map((x) => x.target.join(' ')) }));
}, { tags: AXE_TAGS, only });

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
      const todos = await runAxe(page);
      // WCAG limita nota; boas praticas (landmarks, ordem de titulos, h1...) vao como suspeita
      const axe = todos.filter((v) => v.wcag), boasPraticas = todos.filter((v) => !v.wcag);
      const dom = await page.evaluate(pageChecks, mobile);
      // cores calculadas, comparadas com a mesma pagina em prefers-color-scheme: dark para saber se
      // existe modo escuro (ler as regras CSS falha em file:// e em folha de outro dominio)
      const coresClaro = await page.evaluate(coresDaPagina);
      const maior = w === Math.max(...widths);
      const foco = maior ? await focusCheck(page, Number(o['max-tab']) || 25) : [];
      await page.close();
      // modo escuro: contraste de novo com prefers-color-scheme: dark (se a pagina tem estilo escuro ou --dark)
      let escuro = null;
      if (maior && !o['no-dark']) {
        const pd = await browser.newPage({ viewport: { width: w, height: 900 }, reducedMotion: 'reduce', colorScheme: 'dark' });
        await open(pd, t.url);
        const coresEscuro = await pd.evaluate(coresDaPagina);
        if (o.dark || coresEscuro !== coresClaro) {
          await pd.addScriptTag({ content: axeSource });
          escuro = await runAxe(pd, ['color-contrast']);
        }
        await pd.close();
      }
      pages.push({ pagina: t.slug, url: t.url, largura: w, axe, boasPraticas, ...dom, focoInvisivel: foco, contrasteEscuro: escuro });
    }
    // reflow (WCAG 1.4.10): 320 px de largura = 1280 px com zoom de 400%; nada pode rolar de lado
    if (!o['no-reflow']) {
      const pr = await browser.newPage({ viewport: { width: 320, height: 256 }, reducedMotion: 'reduce' });
      await open(pr, t.url);
      const r = await pr.evaluate(pageChecks, true);
      pages.push({ pagina: t.slug, url: t.url, largura: 320, reflow: true, overflow: r.overflow, vazando: r.vazando });
      await pr.close();
    }
  }
} finally { await browser.close(); }

const lint = o['no-src'] ? null : lintSource(list(o.src, ['.']).map((s) => path.resolve(s)), list(o.tokens, []));

// ---------- tetos de nota ----------
const caps = {};
const cap = (crit, motivo) => (caps[crit] ||= []).push(motivo);
const suspeitas = []; // nao limitam nota: o avaliador decide (como no backend)
for (const p of pages) {
  const tag = `${p.pagina}@${p.largura}`;
  if (p.reflow) {
    if (p.overflow || (p.vazando && p.vazando.length)) cap('legibilidade-celular', `${p.pagina}: reflow falhou em 320 px (WCAG 1.4.10, zoom 400%)${p.overflow ? ` — rola de lado ${p.overflow.scrollWidth}px` : ''}`);
    continue;
  }
  const tp = p.tipografia || {};
  if (tp.pequeno && tp.pequeno.length) cap('legibilidade-celular', `${tag}: ${tp.pequeno.length} bloco(s) de texto corrido < 14 px`);
  if (tp.quase && tp.quase.length) suspeitas.push({ at: tag, regra: 'texto-corrido-abaixo-de-16px', ex: tp.quase.slice(0, 3) });
  if (tp.entrelinha && tp.entrelinha.length) suspeitas.push({ at: tag, regra: 'entrelinha-abaixo-de-1.3', ex: tp.entrelinha.slice(0, 3) });
  if (tp.longa && tp.longa.length) suspeitas.push({ at: tag, regra: 'linha-longa-mais-de-90-caracteres', ex: tp.longa.slice(0, 3) });
  (p.boasPraticas || []).forEach((v) => suspeitas.push({ at: tag, regra: `axe-boa-pratica: ${v.id}`, ex: v.ex }));
  if (p.contrasteEscuro && p.contrasteEscuro.length) cap('acessibilidade', `${tag}: contraste no modo escuro (${p.contrasteEscuro[0].n} elementos)`);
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

// a mesma suspeita em varias larguras da mesma pagina vira uma linha so: "index@360,1440"
{
  const m = new Map();
  for (const s of suspeitas) {
    const [pg, w] = s.at.split('@'), k = pg + '|' + s.regra;
    if (m.has(k)) m.get(k).at += ',' + w; else m.set(k, { ...s });
  }
  suspeitas.splice(0, suspeitas.length, ...m.values());
}

// o que estas checagens NAO cobrem: vai no relatorio para nao parecer "tudo certo"
const naoCoberto = [
  'leitor de tela real (NVDA/VoiceOver) e navegacao por voz',
  'estados que exigem interacao (hover, erro de formulario, vazio, carregando) - capture com shoot.mjs --click/--estado',
  ...(pages.some((p) => p.contrasteEscuro) ? [] : ['modo escuro (pagina sem estilo escuro detectado; force com --dark)']),
  ...(lint ? [] : ['cor solta no codigo (--no-src)']),
];
const report = { data: new Date().toISOString(), tetos: Object.fromEntries(Object.keys(caps).map((k) => [k, 6])), motivos: caps, suspeitas, naoCoberto, paginas: pages, coresSoltas: lint };
mkdir(path.dirname(outFile));
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));

// ---------- resumo ----------
const L = (s) => console.log(s);
L('\nBANCA-SELO DESIGN — checagens automaticas\n');
for (const p of pages) {
  if (p.reflow) { L(`${p.pagina} @ 320px (reflow, zoom 400%)\n  rolagem horiz .. ${p.overflow ? `${p.overflow.scrollWidth}px — ${p.overflow.culpados.join('; ')}` : 'ok'}`); continue; }
  const ax = p.axe.length ? p.axe.map((v) => `${v.id}(${v.n})`).join(', ') : 'ok';
  const tp = p.tipografia || {};
  L(`${p.pagina} @ ${p.largura}px`);
  L(`  tipografia ..... ${tp.amostras ? `${tp.amostras} bloco(s) de texto; <14px ${tp.pequeno.length}, <16px ${tp.quase.length}, entrelinha<1.3 ${tp.entrelinha.length}${p.largura > 480 ? `, linha>90 car. ${tp.longa.length}` : ''}` : 'sem texto corrido'}`);
  L(`  axe ............ ${ax}`);
  if (p.contrasteEscuro) L(`  modo escuro .... ${p.contrasteEscuro.length ? p.contrasteEscuro.map((v) => `${v.id}(${v.n})`).join(', ') : 'ok'}`);
  if (p.largura <= 480) L(`  alvos < 44px ... ${p.targets.length ? p.targets.slice(0, 5).map((t) => `${t.el} ${t.w}x${t.h}`).join('; ') + (p.targets.length > 5 ? ` (+${p.targets.length - 5})` : '') : 'ok'}`);
  L(`  rolagem horiz .. ${p.overflow ? `${p.overflow.scrollWidth}px — ${p.overflow.culpados.join('; ')}` : 'ok'}`);
  L(`  texto cortado .. ${p.clipped.length ? p.clipped.slice(0, 5).join('; ') : 'ok'}`);
  L(`  vaza da tela ... ${p.vazando && p.vazando.length ? p.vazando.slice(0, 5).join('; ') : 'ok'}`);
  if (p.focoInvisivel.length || p.largura === Math.max(...widths)) L(`  foco visivel ... ${p.focoInvisivel.length ? p.focoInvisivel.slice(0, 5).join('; ') : 'ok'}`);
}
if (lint) L(`\ncores soltas ..... ${lint.length ? lint.length + '\n' + lint.slice(0, 15).map((h) => `  ${h.at}  ${h.valor}`).join('\n') + (lint.length > 15 ? `\n  (+${lint.length - 15})` : '') : 'ok'}`);
L(`suspeitas ........ ${suspeitas.length ? suspeitas.length + '\n' + suspeitas.slice(0, 10).map((s) => `  ${s.at}  ${s.regra}`).join('\n') + (suspeitas.length > 10 ? `\n  (+${suspeitas.length - 10})` : '') + '\n  (nao limitam nota: o avaliador decide se procedem)' : 'ok'}`);
L(`nao coberto ...... ${naoCoberto.join('; ')}`);
L('\nTETOS DE NOTA');
if (!Object.keys(caps).length) L('  nenhum — todas as checagens passaram');
for (const [k, v] of Object.entries(caps)) L(`  ${k} <= 6\n${v.slice(0, 4).map((m) => '    - ' + m).join('\n')}${v.length > 4 ? `\n    (+${v.length - 4})` : ''}`);
L(`\nrelatorio: ${path.relative(process.cwd(), outFile)}\n`);
process.exit(Object.keys(caps).length ? 1 : 0);
