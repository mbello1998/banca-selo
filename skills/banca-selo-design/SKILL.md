---
name: banca-selo-design
description: Use SEMPRE ao terminar qualquer trabalho que mexa em interface (tela, página, componente, estilo, layout) em qualquer projeto, antes de declarar pronto: site, app web, app mobile ou programa desktop. Use também quando o usuário pedir "melhora o design", "deixa mais bonito", "dá um upgrade visual", "a página está lenta", "melhora a acessibilidade", "aplica a banca-selo", "passa na banca", "aplica o contrato de estilo" ou invocar /banca-selo-design. Irmã de banca-selo-backend (APIs) e banca-selo-auditoria (repositório inteiro).
---

# Banca-selo · design

Melhoria de design para qualquer interface: site, app web, app mobile ou programa desktop.
O objetivo é elevar o visual e a experiência sem quebrar o que já funciona.

## 0. Padrão de entrega (sempre ativo)

Este contrato é o padrão de qualidade de todo projeto. Ao terminar uma tarefa que altere qualquer interface:

1. Não declarar "pronto" ainda.
2. Escolher o modo (seção 1) e rodar o loop dele nas telas afetadas pela tarefa (não no projeto inteiro).
3. Se alguma nota ficar abaixo de 8, corrigir antes de entregar. Se bater o limite de rodadas, entregar com o relatório de parada da seção 1.
4. Entregar com a tabela de notas final e o antes/depois.

Tarefas sem interface (backend, script, config) não passam pelo loop.

### 0.1 Triagem rápida na chamada direta (antes do fluxo completo)

Quando o usuário chamar `/banca-selo-design` diretamente num projeto ("olha o visual", "passa a banca aqui"):
1. Rode primeiro o olhar rápido sem editar nada: `node "${CLAUDE_SKILL_DIR}/../banca-selo/scripts/triagem.mjs" --pilar design --out out/triagem.json --historico` (e `check.mjs --rapido` se já houver HTML/URL no ar).
2. Mostre os pontos ruins, a grade conservadora (`estimativa atual` vs `alvo realista`, sem prometer `10`) e o caminho de `out/historico/GUIA.md`.
3. Peça o aceite do usuário antes de editar código, capturar `shoot.mjs` ou iniciar rodadas.
4. *Exceção pós-edição:* quando a skill dispara automaticamente pela regra `always_on` ao fim de uma mudança de UI que você acabou de implementar, siga direto no loop de entrega nas telas afetadas e registre no final com `historico.mjs`.

### O "antes" quando a tarefa já terminou

Como o contrato roda no fim, o "antes" pode não ter sido capturado. Em ordem de preferência:

1. **Capturar no início da próxima vez.** Ao começar qualquer tarefa de interface, rodar `shoot.mjs --label before` antes de editar.
2. **Recuperar do git.** Se o projeto tem git e a versão anterior roda como arquivo (site estático) ou com build simples: `git worktree add out/_before HEAD`, apontar o `shoot.mjs --label before` para essa pasta e depois `git worktree remove out/_before`. Não usar `git stash` nem `checkout` na pasta de trabalho.
3. **Sem antes.** Entregar só o "depois" e dizer explicitamente que não houve comparação.

## 1. Modos

| | Rápido | Completo |
|---|---|---|
| Quando | Ajuste em tela que já existe: cor, espaçamento, texto, um componente, até ~3 arquivos de estilo | Tela ou página nova, redesign, mudança de layout, pedido explícito ("aplica a banca-selo", "melhora o design") |
| Captura | Só as telas afetadas, larguras 360 e 1440 | Todas as telas afetadas, larguras 360, 768 e 1440 |
| Checagens | `check.mjs` obrigatório | `check.mjs` obrigatório |
| Notas | Você mesmo, com a rubrica, só nos critérios que a tarefa tocou | Avaliador separado (subagente), com a rubrica, em todos os critérios |
| Rodadas | 1 rodada; se algo ficar < 8, corrige e roda de novo só o `check.mjs` | Até todas as notas 8+, **no máximo 4 rodadas** |
| Entrega | 1 linha por critério tocado + falhas corrigidas | Tabela completa + antes/depois + o que mudou por rodada |

Na dúvida entre os dois, usar o rápido e dizer ao usuário que o completo está disponível.

### Limite de rodadas (modo completo)

Uma rodada = corrigir → `check.mjs` → capturar → avaliador. Na 4ª rodada, se ainda houver nota < 8, **parar** e entregar com este relatório, sem começar a 5ª:

```
Parei na rodada 4 de 4.
Notas finais: <tabela>
Ainda abaixo de 8:
- <critério> (<nota>) — o que trava: <causa concreta> — o que resolveria: <decisão ou recurso que falta>
Evolução: rodada 1 <média> → 2 <média> → 3 <média> → 4 <média>
```

Pare antes da 4ª também se duas rodadas seguidas não subirem nenhuma nota: o problema não é de execução. Geralmente falta conteúdo, marca, imagem ou uma decisão do usuário. Diga qual.

## 2. Ferramentas (sites e apps web)

Scripts em `${CLAUDE_SKILL_DIR}/scripts/` (`${CLAUDE_SKILL_DIR}` = a pasta deste `SKILL.md`; se a variável não expandir, use o caminho real da pasta — no Claude Code `~/.claude/skills/banca-selo-design`, no Antigravity `~/.gemini/config/plugins/claude-skills/skills/banca-selo-design`). Só precisam de Node 18+; não tem passo de instalação:

- `playwright-core` e `axe-core` vêm junto em `node_modules/` (13 MB).
- Navegador: usa o Chromium do Playwright, se houver; senão o Chrome ou o Edge da máquina; sem nenhum, baixa o Chromium sozinho na primeira execução.
- Se a pasta `node_modules/` sumir, o script roda `npm install` sozinho na pasta da skill.

Capturar e comparar (rodar na raiz do projeto). Site estático: apontar `--url` direto para o `.html`, sem servidor. Framework: reaproveitar o servidor de dev que já estiver no ar; subir no máximo um.

```bash
node "${CLAUDE_SKILL_DIR}/scripts/shoot.mjs" --url http://localhost:4321 --pages /,/contato --label before
# ... fazer as mudanças ...
node "${CLAUDE_SKILL_DIR}/scripts/shoot.mjs" --url http://localhost:4321 --pages /,/contato --label after
node "${CLAUDE_SKILL_DIR}/scripts/shoot.mjs" --compare out/before out/after
```

- Saída: `out/<label>/<pagina>-<largura>.png` (página inteira) e `out/compare/` lado a lado, na mesma escala.
- Também gera, sem pedir:
  - `out/<label>/squint/`: a primeira dobra **borrada** na maior largura. É o teste dos 2 segundos: o ponto focal e a ação principal têm que aparecer sem ler texto.
  - `<pagina>--escuro-<largura>.png`: modo escuro, só quando a página muda de cor com `prefers-color-scheme: dark` (ou com `--dark`).
  - No `--compare`: `*.diff.png` (em vermelho o que mudou) e `diff.json` (% de pixels por tela). Tela que não era pra mudar e mudou é **mudança não pedida**.
- `--widths 360,1440` no modo rápido. Padrão: `360,768,1440`.
- Estados que exigem interação (erro, vazio, menu aberto): `--click "<seletor>" --estado <nome>` (gera `out/<label>/<pagina>--<estado>-<largura>.png`).

Checar:

```bash
node "${CLAUDE_SKILL_DIR}/scripts/check.mjs" --url http://localhost:4321 --pages /,/contato --src src
```

- No navegador, por página e largura: axe-core (WCAG 2.2 AA), alvos de toque < 44 px (larguras ≤ 480), rolagem horizontal, texto cortado sem reticências, foco visível navegando com Tab.
- Tipografia do texto corrido (parágrafos, listas, células com 40+ caracteres): corpo < 14 px no celular é teto; < 16 px, entrelinha < 1,3 e linha com mais de 90 caracteres no desktop viram suspeita.
- Reflow (WCAG 1.4.10): a página em 320 px, que equivale a 1280 px com zoom de 400%, não pode rolar de lado.
- Modo escuro: contraste de novo com `prefers-color-scheme: dark`, quando a página tem modo escuro.
- **Desempenho** (celular 360 px, CPU 4x mais lenta, 4G lenta, por página): LCP, CLS, TBT, FCP e TTFB pelos limites do web.dev. LCP, CLS ou TBT na faixa ruim (> 4 s, > 0,25, > 600 ms) é teto; "precisa melhorar" vira suspeita. Na rede: CSS/JS bloqueando a pintura, imagem sem `width`/`height` (CLS), imagem > 200 KB ou fora de WebP/AVIF, texto sem compressão, estático sem cache e JS total. Arquivo `.html` local mede só a página (sem rede): para compressão e cache, aponte para o servidor. `--no-perf` pula.
- Alvo de toque: o teto usa 44 px (WCAG 2.5.5 AAA e guias da Apple/Google); o mínimo AA (2.5.8) é 24 px. O relatório cita os dois.
- Regras de boas práticas do axe (um `main`, um `h1`, ordem dos títulos, landmarks) não limitam nota: vão como **suspeitas** para o avaliador decidir.
- O relatório lista o que **não foi coberto** (leitor de tela real, estados que exigem interação). Isso vai na entrega.
- No código (`--src`): cor solta (`#hex`, `rgb()`, `hsl()`, `oklch()`) fora dos arquivos de token. Definições `--var: valor` e SVG inline são permitidas. `--tokens arq1,arq2` aponta os arquivos de token; padrão: nomes com `token`, `theme` ou `variables`.
- Saída: resumo no console, `out/check.json` e código de saída 1 se algum critério ficou limitado.

Apps nativos ou desktop: capturar pelo emulador, simulador ou janela do app, nos mesmos nomes de pasta (`out/before`, `out/after`). O `check.mjs` não se aplica; fazer as mesmas checagens à mão (contraste, alvo ≥ 44 pt/48 dp, texto cortado, foco) e registrar no relatório.

## 3. Antes de mexer em qualquer coisa

1. Identificar o tipo de projeto: site estático, framework web (React, Vue, Astro, Next...), mobile (Flutter, React Native, SwiftUI, Compose) ou desktop (Electron, Qt, WPF, Tauri...).
2. Descobrir como rodar o projeto e subir o servidor de dev, quando houver.
3. Mapear o sistema visual atual: fontes, cores, espaçamentos, raios, sombras, componentes repetidos.
4. Capturar o "antes" com `shoot.mjs --label before`.

## 4. Rotas de melhoria

- **Rota A — Tokens primeiro:** extrair cores, tipografia, espaçamento e raios para variáveis (CSS custom properties, theme do framework, resources do app). Depois trocar valores soltos pelos tokens.
- **Rota B — Componente por componente:** botões, inputs, cards, navegação, tabelas, modais. Cada um com todos os estados: padrão, hover, foco, ativo, desabilitado, carregando, vazio, erro.
- **Rota C — Tela por tela:** hierarquia, ritmo vertical, alinhamento a um grid, respiro entre seções.
- **Movimento (opcional):** só onde ajuda a entender a mudança de estado. Respeitar `prefers-reduced-motion`.

Ordem padrão: A → B → C. Movimento por último.

## 5. Contrato

- Um sistema de tokens é a única fonte de verdade. Nenhuma cor, tamanho ou espaçamento solto no código.
- Escala de espaçamento fixa (ex.: 4/8/12/16/24/32/48/64). Escala tipográfica fixa (5 a 7 tamanhos).
- Não mudar lógica, rotas, dados nem comportamento. Só apresentação, salvo pedido explícito.
- Toda mudança precisa funcionar em tela pequena (360 px) e grande (1440 px+), ou nos tamanhos de janela do app.
- Contraste mínimo WCAG AA (4.5:1 texto, 3:1 elementos grandes e de UI). Foco visível sempre.

### Visual

- Defaults proibidos: gradiente roxo/azul genérico, tudo centralizado, cards idênticos em grade sem hierarquia, glassmorphism sem motivo, sombras pesadas em tudo, ícones decorativos sem função, tudo entrando com fade.
- Uma fonte display, uma fonte de texto/UI. Uma cor de destaque, a menos que a marca defina outra coisa.
- Cada tela precisa ter um ponto focal claro e uma ação principal óbvia.
- Densidade adequada ao uso: app de trabalho é mais denso; site de marca respira mais.

## 6. Loop antes de mostrar qualquer coisa

1. Rodar `check.mjs`. Cada falha limita a nota de um critério a **no máximo 6**, sem exceção:

   | Falha automática | Critério limitado a 6 |
   |---|---|
   | Contraste (axe `color-contrast`) | acessibilidade; legibilidade-celular se for em ≤ 480 px |
   | Outra violação axe séria ou crítica | acessibilidade |
   | Alvo de toque < 44 px | acessibilidade, legibilidade-celular |
   | Rolagem horizontal | legibilidade-celular, espaçamento |
   | Texto cortado | legibilidade-celular |
   | Foco invisível | acessibilidade, estados |
   | Cor solta fora dos tokens | consistência |
   | Texto corrido < 14 px no celular | legibilidade-celular |
   | Reflow falhou em 320 px (WCAG 1.4.10) | legibilidade-celular |
   | Contraste no modo escuro | acessibilidade |
   | LCP > 4 s, CLS > 0,25 ou TBT > 600 ms no celular | desempenho |

2. Capturar o "depois" e gerar o `--compare`. OLHAR as imagens de `out/compare/`, a miniatura borrada (`out/after/squint/`) e o `diff.json`: tela com % alto que não estava no pedido é mudança não pedida, então desfaça ou pergunte.
3. Dar nota de 1 a 10 usando as âncoras de `references/rubrica.md` (4, 6, 8, 10 por critério), respeitando os tetos do passo 1.
   - **Modo completo:** a nota vem de um avaliador separado que só vê as imagens, o `check.json` e a rubrica. Prompt e regras em `references/avaliador.md`. Nota final = menor valor entre avaliador e teto. Divergência de 2+ pontos: vale a do avaliador.
   - **Modo rápido:** você mesmo dá a nota, com a rubrica aberta.

   Critérios:
   - hierarquia visual (o olho sabe onde ir primeiro?)
   - legibilidade em tela de celular
   - consistência (tokens, componentes, alinhamento)
   - espaçamento e ritmo
   - estados e feedback (hover, foco, erro, vazio, carregando)
   - acessibilidade (contraste, foco, tamanho de alvo ≥ 44 px)
   - fidelidade à marca
   - desempenho (medido: LCP, CLS, TBT no celular)
   - qualidade do movimento (se houver)
4. Corrigir na ordem: todas as falhas automáticas do `check.mjs`, depois os 3 piores problemas (os do avaliador, no modo completo). Repetir até todas as notas serem 8+ (respeitando o limite de rodadas da seção 1).
5. Só então apresentar, com o antes/depois e a tabela de notas final. Dizer quem deu a nota (avaliador ou autoavaliação) e o resultado do `check.mjs` (passou ou o que ficou).

## 7. Regras gerais

- Manter o CLAUDE.md do projeto atualizado a cada decisão de design (tokens, fontes, cor de destaque, componentes), sem precisar pedir.
- Screenshots, comparações e `check.json` vão em `out/` e não são versionados (adicionar `out/` ao `.gitignore`).
- Mudanças grandes vão em etapas pequenas e verificáveis. Nunca reescrever tudo de uma vez.
- **Dependências:** `node_modules/` vem versionado (playwright-core e axe-core, versões exatas), travado pelo `package-lock.json` (sha512). Se a pasta sumir, o script roda `npm ci --ignore-scripts` sozinho. `npm test` e `npm run lint` nesta pasta testam a própria skill.
