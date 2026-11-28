#!/usr/bin/env node
// Desenha assets/linha-do-tempo.svg (desktop) e assets/linha-do-tempo-mobile.svg (360 px) e
// atualiza o bloco da linha do tempo no README.md a partir de docs/linha-do-tempo.json.
//
//   node tools/linha-do-tempo.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dados = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/linha-do-tempo.json'), 'utf8'));
const { total, marcos } = dados;

const COR = { design: '#38bdf8', backend: '#10b981', auditoria: '#c084fc', todas: '#fbbf24' };
const NOME = { design: 'design', backend: 'backend', auditoria: 'auditoria', todas: 'as 3 skills' };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (n) => n.toLocaleString('pt-BR');
const mi = (n) => (n >= 1e6 ? `${(n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi` : `${Math.round(n / 1e3)} mil`);
const horas = (m) => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
const dia = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
const hora = (s) => s.slice(11, 16);

const quebrar = (s, max1 = 62, max2 = 72) => {
  if (s.length <= max1) return [s];
  const corte = s.lastIndexOf(' ', max1);
  const p = corte > 20 ? corte : max1;
  const resto = s.slice(p).trim();
  if (resto.length <= max2) return [s.slice(0, p).trim(), resto];
  const c2 = resto.lastIndexOf(' ', max2);
  const p2 = c2 > 20 ? c2 : max2;
  return [s.slice(0, p).trim(), `${resto.slice(0, p2).trim()}…`];
};

const envolver = (s, max = 28) => {
  const linhas = [];
  let resto = s.trim();
  while (resto.length > max) {
    const corte = resto.lastIndexOf(' ', max);
    const p = corte > 10 ? corte : max;
    linhas.push(resto.slice(0, p).trim());
    resto = resto.slice(p).trim();
  }
  if (resto) linhas.push(resto);
  return linhas;
};

const maxTok = Math.max(...marcos.map((m) => m.tokensSaida), 1);
const sessLabel =
  total.claudeSessoes && total.antigravitySessoes
    ? `${total.claudeSessoes} Claude + ${total.antigravitySessoes} Antigravity`
    : `${total.sessoes} sessões`;
const sessMobile =
  total.claudeSessoes && total.antigravitySessoes
    ? `${total.claudeSessoes} Claude · ${total.antigravitySessoes} AG`
    : `${total.sessoes} sessões`;
const rodapeTxt = `Medido nos transcripts do Claude Code e do Antigravity (usage), horário de Brasília · barra = tokens gerados · ${dados.geradoEm}.`;

// ---------- SVG Desktop (1000 px) ----------
const W = 1000,
  TOPO = 250,
  LINHA = 102,
  H = TOPO + marcos.length * LINHA + 66;
const caixa = (x, rotulo, valor, sub) =>
  `<g transform="translate(${x},118)"><rect width="218" height="96" rx="14" fill="#131b27" stroke="#263244"/>` +
  `<text x="18" y="30" class="rot">${esc(rotulo)}</text><text x="18" y="62" class="val">${esc(valor)}</text>` +
  `<text x="18" y="83" class="sub">${esc(sub)}</text></g>`;

const linhas = marcos
  .map((m, i) => {
    const y = TOPO + i * LINHA,
      cor = COR[m.skill] || COR.todas;
    const barra = m.medido ? Math.max(4, Math.round((m.tokensSaida / maxTok) * 190)) : 0;
    const medida = m.medido ? `${m.ativoMin} min · ${mi(m.tokensSaida)} gerados · ${mi(m.tokensTotal)} processados` : 'fora do registro';
    const novoDia = i === 0 || dia(m.de) !== dia(marcos[i - 1].de);
    const dets = quebrar(m.detalhe);
    const detSvg = dets.map((t, idx) => `<text x="182" y="${y + 39 + idx * 19}" class="det">${esc(t)}</text>`).join('');
    const trilha = `<rect x="754" y="${y + 32}" width="190" height="6" rx="3" fill="#1e293b"/>`;
    const preench = barra ? `<rect x="754" y="${y + 32}" width="${barra}" height="6" rx="3" fill="${cor}"/>` : '';
    return (
      (novoDia ? `<text x="40" y="${y + 25}" class="dia">${dia(m.de)}</text>` : '') +
      `<text x="40" y="${y + (novoDia ? 46 : 36)}" class="hora">${hora(m.de)}</text>` +
      `<circle cx="132" cy="${y + 33}" r="9" fill="${cor}"/><circle cx="132" cy="${y + 33}" r="15" fill="${cor}" opacity=".18"/>` +
      `<rect x="160" y="${y - 10}" width="800" height="86" rx="12" fill="#131b27" stroke="#263244"/>` +
      `<rect x="160" y="${y - 10}" width="5" height="86" rx="2" fill="${cor}"/>` +
      `<text x="182" y="${y + 16}" class="tit">${esc(m.titulo)}</text>` +
      detSvg +
      `<text x="944" y="${y + 16}" class="tag" fill="${cor}" text-anchor="end">${esc(NOME[m.skill] || m.skill)}</text>` +
      trilha +
      preench +
      `<text x="944" y="${y + 58}" class="med" text-anchor="end">${esc(medida)}</text>`
    );
  })
  .join('\n');

const svgDesktop = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t d">
<title id="t">Linha do tempo da banca-selo</title>
<desc id="d">Do contrato-de-estilo em ${esc(total.inicio)} até ${esc(total.ultimo)}: ${horas(total.ativoMin)} ativos e ${num(total.tokensSaida)} tokens gerados.</desc>
<style>
  text { font-family: -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }
  .h1 { font-size: 30px; font-weight: 700; fill: #f0f6fc; }
  .lead { font-size: 15.5px; fill: #e6edf3; }
  .rot { font-size: 12.5px; fill: #c9d1d9; letter-spacing: .05em; text-transform: uppercase; }
  .val { font-size: 26px; font-weight: 700; fill: #f0f6fc; }
  .sub { font-size: 13px; fill: #c9d1d9; }
  .dia { font-size: 13.5px; font-weight: 700; fill: #f0f6fc; }
  .hora { font-size: 13.5px; fill: #e6edf3; font-variant-numeric: tabular-nums; }
  .tit { font-size: 17px; font-weight: 650; fill: #f0f6fc; }
  .det { font-size: 14px; fill: #e6edf3; }
  .tag { font-size: 12px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase; }
  .med { font-size: 13px; fill: #c9d1d9; font-variant-numeric: tabular-nums; }
  .rod { font-size: 13px; fill: #c9d1d9; }
</style>
<rect width="${W}" height="${H}" rx="22" fill="#0b0f17" stroke="#1f2937"/>
<text x="40" y="58" class="h1">banca-selo · linha do tempo</text>
<text x="40" y="86" class="lead">Do primeiro rascunho (${esc(dia(total.inicio))} ${esc(hora(total.inicio))}) até agora: cada etapa, quando aconteceu, quanto tempo e quantos tokens custou.</text>
${caixa(40, 'tempo ativo', horas(total.ativoMin), sessLabel)}
${caixa(274, 'tokens gerados', mi(total.tokensSaida), `${num(total.tokensSaida)} de saída`)}
${caixa(508, 'tokens processados', mi(total.tokensTotal), 'contexto em cache')}
${caixa(742, 'respostas do modelo', num(total.respostas), `${marcos.length} etapas`)}
<line x1="132" y1="${TOPO + 33}" x2="132" y2="${TOPO + (marcos.length - 1) * LINHA + 33}" stroke="#263244" stroke-width="2"/>
${linhas}
<text x="40" y="${H - 26}" class="rod">${esc(rodapeTxt)}</text>
</svg>
`;

// ---------- SVG Mobile (360 px) ----------
const WM = 360;
const kpiM = (x, y, rotulo, valor, sub) =>
  `<g transform="translate(${x},${y})"><rect width="158" height="88" rx="12" fill="#131b27" stroke="#263244"/>` +
  `<text x="12" y="25" class="rot">${esc(rotulo)}</text><text x="12" y="55" class="val">${esc(valor)}</text>` +
  `<text x="12" y="76" class="sub">${esc(sub)}</text></g>`;

let ym = 300;
const nosMobile = [];
const cardsMobile = marcos
  .map((m) => {
    const cor = COR[m.skill] || COR.todas;
    const dets = envolver(m.detalhe, 29);
    const cardH = 108 + dets.length * 24;
    const barra = m.medido ? Math.max(4, Math.round((m.tokensSaida / maxTok) * 282)) : 0;
    const medida = m.medido ? `${m.ativoMin} min · ${mi(m.tokensSaida)} ger. · ${mi(m.tokensTotal)} proc.` : 'fora do registro';
    const cy = ym + 26;
    nosMobile.push(cy);
    const detSvg = dets.map((t, idx) => `<text x="48" y="${ym + 72 + idx * 24}" class="det">${esc(t)}</text>`).join('');
    const yBar = ym + 68 + dets.length * 24;
    const trilha = `<rect x="48" y="${yBar}" width="282" height="6" rx="3" fill="#1e293b"/>`;
    const preench = barra ? `<rect x="48" y="${yBar}" width="${barra}" height="6" rx="3" fill="${cor}"/>` : '';
    const bloco =
      `<circle cx="15" cy="${cy}" r="6" fill="${cor}"/><circle cx="15" cy="${cy}" r="10" fill="${cor}" opacity=".18"/>` +
      `<rect x="32" y="${ym}" width="312" height="${cardH}" rx="12" fill="#131b27" stroke="#263244"/>` +
      `<rect x="32" y="${ym}" width="4" height="${cardH}" rx="2" fill="${cor}"/>` +
      `<text x="48" y="${ym + 23}" class="hora">${dia(m.de)} · ${hora(m.de)}</text>` +
      `<text x="330" y="${ym + 23}" class="tag" fill="${cor}" text-anchor="end">${esc(NOME[m.skill] || m.skill)}</text>` +
      `<text x="48" y="${ym + 47}" class="tit">${esc(m.titulo)}</text>` +
      detSvg +
      trilha +
      preench +
      `<text x="48" y="${yBar + 24}" class="med">${esc(medida)}</text>`;
    ym += cardH + 14;
    return bloco;
  })
  .join('\n');

const rodLines = envolver(rodapeTxt, 37);
const HM = ym + 24 + rodLines.length * 20;
const rodMobileSvg = rodLines.map((t, idx) => `<text x="16" y="${ym + 18 + idx * 20}" class="rod">${esc(t)}</text>`).join('');

const svgMobile = `<svg xmlns="http://www.w3.org/2000/svg" width="${WM}" height="${HM}" viewBox="0 0 ${WM} ${HM}" role="img" aria-labelledby="tm dm">
<title id="tm">Linha do tempo da banca-selo</title>
<desc id="dm">Do contrato-de-estilo em ${esc(total.inicio)} até ${esc(total.ultimo)}: ${horas(total.ativoMin)} ativos e ${num(total.tokensSaida)} tokens gerados.</desc>
<style>
  text { font-family: -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }
  .h1 { font-size: 22px; font-weight: 700; fill: #f0f6fc; }
  .lead { font-size: 15px; fill: #e6edf3; }
  .rot { font-size: 12px; fill: #c9d1d9; letter-spacing: .04em; text-transform: uppercase; }
  .val { font-size: 22px; font-weight: 700; fill: #f0f6fc; }
  .sub { font-size: 13.5px; fill: #c9d1d9; }
  .hora { font-size: 14px; fill: #e6edf3; font-variant-numeric: tabular-nums; }
  .tit { font-size: 18px; font-weight: 650; fill: #f0f6fc; }
  .det { font-size: 17.5px; fill: #e6edf3; }
  .tag { font-size: 12px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
  .med { font-size: 14px; fill: #c9d1d9; font-variant-numeric: tabular-nums; }
  .rod { font-size: 14px; fill: #c9d1d9; }
</style>
<rect width="${WM}" height="${HM}" rx="18" fill="#0b0f17" stroke="#1f2937"/>
<text x="16" y="38" class="h1">banca-selo · linha do tempo</text>
<text x="16" y="61" class="lead">De ${esc(dia(total.inicio))} ${esc(hora(total.inicio))} até agora: etapas,</text>
<text x="16" y="81" class="lead">tempo ativo e tokens por rodada.</text>
${kpiM(16, 98, 'tempo ativo', horas(total.ativoMin), sessMobile)}
${kpiM(186, 98, 'tokens gerados', mi(total.tokensSaida), `${num(total.tokensSaida)} de saída`)}
${kpiM(16, 198, 'processados', mi(total.tokensTotal), 'contexto em cache')}
${kpiM(186, 198, 'respostas', num(total.respostas), `${marcos.length} etapas`)}
<line x1="15" y1="${nosMobile[0]}" x2="15" y2="${nosMobile[nosMobile.length - 1]}" stroke="#263244" stroke-width="2"/>
${cardsMobile}
${rodMobileSvg}
</svg>
`;

fs.mkdirSync(path.join(ROOT, 'assets'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'assets/linha-do-tempo.svg'), svgDesktop);
fs.writeFileSync(path.join(ROOT, 'assets/linha-do-tempo-mobile.svg'), svgMobile);

// ---------- README ----------
const tabela = [
  '| Data | Hora | Etapa | Skill | Tempo ativo | Tokens gerados | Tokens processados |',
  '|---|---|---|---|---:|---:|---:|',
  ...marcos.map(
    (m) =>
      `| ${dia(m.de)} | ${hora(m.de)} | **${m.titulo}**: ${m.detalhe} | ${NOME[m.skill] || m.skill} | ${m.medido ? `${m.ativoMin} min` : '—'} | ${m.medido ? num(m.tokensSaida) : 'não registrado'} | ${m.medido ? num(m.tokensTotal) : '—'} |`,
  ),
  `| **Total** | | ${dia(total.inicio)} ${hora(total.inicio)} → ${dia(total.ultimo)} ${hora(total.ultimo)} | | **${horas(total.ativoMin)}** | **${num(total.tokensSaida)}** | **${num(total.tokensTotal)}** |`,
].join('\n');
const bloco = `<!-- linha-do-tempo:inicio (gerado por tools/linha-do-tempo.mjs; nao edite a mao) -->
## Linha do tempo do projeto

<p align="center">
  <picture>
    <source media="(max-width: 640px)" srcset="assets/linha-do-tempo-mobile.svg">
    <img src="assets/linha-do-tempo.svg" alt="Linha do tempo da banca-selo: ${horas(total.ativoMin)} de trabalho ativo e ${mi(total.tokensSaida)} de tokens gerados" width="100%">
  </picture>
</p>

**Ordem dos dados:** os números seguem a sequência cronológica de criação (de \`${dia(total.inicio)} ${hora(total.inicio)}\` até \`${dia(total.ultimo)} ${hora(total.ultimo)}\`), do gráfico geral para o detalhamento por etapa na tabela abaixo:
1. **Data e Hora** — janela de início de cada marco em horário de Brasília (UTC−3).
2. **Etapa e Skill** — o que foi construído/corrigido e qual pilar atuou (\`design\`, \`backend\`, \`auditoria\` ou \`as 3 skills\`).
3. **Tempo ativo** — soma dos intervalos \`< 15 min\` entre eventos das sessões principais (pausas longas ficam fora; subagentes paralelos não somam tempo duplicado).
4. **Tokens gerados** — tokens de saída (\`output_tokens\`) produzidos no Claude Code e no Antigravity (incluindo subagentes).
5. **Tokens processados** — entrada nova + gravação e leitura de cache reenviadas a cada resposta do modelo.

${tabela}

Medido nos transcripts do Claude Code e do Antigravity (${sessLabel}).${total.naoMedidos.length ? ` Sem medida: ${total.naoMedidos.join(', ')}.` : ''} Detalhamento narrativo em [Linha do tempo](#linha-do-tempo) e changelog por skill em [CHANGELOG.md](CHANGELOG.md).
<!-- linha-do-tempo:fim -->`;
const README = path.join(ROOT, 'README.md');
let readme = fs.readFileSync(README, 'utf8').replace(/\r\n/g, '\n');
const re = /<!-- linha-do-tempo:inicio[\s\S]*?<!-- linha-do-tempo:fim -->/;
if (re.test(readme)) readme = readme.replace(re, () => bloco);
else readme = readme.replace(/\n## Instalar/, () => `\n${bloco}\n\n## Instalar`);
fs.writeFileSync(README, readme);
console.log(`assets/linha-do-tempo.svg, assets/linha-do-tempo-mobile.svg (${marcos.length} etapas) e README.md atualizados`);
