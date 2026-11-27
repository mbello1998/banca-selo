---
name: contrato-de-estilo
description: Contrato de estilo para melhorar o design de qualquer interface — site, app web, app mobile ou programa desktop — sem quebrar o que funciona. Checagens automáticas (axe-core, alvos de toque, rolagem horizontal, texto cortado, foco visível, cor solta fora dos tokens) limitam as notas; captura antes/depois em 360/768/1440 px; modo rápido para ajustes e modo completo para telas novas. Use SEMPRE ao terminar qualquer trabalho que mexa em interface (tela, página, componente, estilo) em qualquer projeto, antes de declarar pronto. Use também quando o usuário pedir "melhora o design", "deixa mais bonito", "dá um upgrade visual", "aplica o contrato de estilo" ou invocar /contrato-de-estilo.
---

# Contrato de estilo

Melhoria de design para qualquer interface: site, app web, app mobile ou programa desktop.
O objetivo é elevar o visual e a experiência sem quebrar o que já funciona.

## 0. Padrão de entrega (sempre ativo)

Este contrato é o padrão de qualidade de todo projeto. Ao terminar uma tarefa que altere qualquer interface:

1. Não declarar "pronto" ainda.
2. Escolher o modo (seção 1) e rodar o loop dele nas telas afetadas pela tarefa (não no projeto inteiro).
3. Se alguma nota ficar abaixo de 8, corrigir antes de entregar.
4. Entregar com a tabela de notas final e o antes/depois.

Tarefas sem interface (backend, script, config) não passam pelo loop.

## 1. Modos

| | Rápido | Completo |
|---|---|---|
| Quando | Ajuste em tela que já existe: cor, espaçamento, texto, um componente, até ~3 arquivos de estilo | Tela ou página nova, redesign, mudança de layout, pedido explícito ("aplica o contrato de estilo", "melhora o design") |
| Captura | Só as telas afetadas, larguras 360 e 1440 | Todas as telas afetadas, larguras 360, 768 e 1440 |
| Checagens | `check.mjs` obrigatório | `check.mjs` obrigatório |
| Notas | Só os critérios que a tarefa tocou | Todos os critérios da seção 6 |
| Rodadas | 1 rodada; se algo ficar < 8, corrige e roda de novo só o `check.mjs` | Até todas as notas 8+, no máximo 4 rodadas |
| Entrega | 1 linha por critério tocado + falhas corrigidas | Tabela completa + antes/depois + o que mudou por rodada |

Na dúvida entre os dois, usar o rápido e dizer ao usuário que o completo está disponível.
Se passar de 4 rodadas no completo, parar e entregar o estado atual dizendo o que travou.

## 2. Ferramentas (sites e apps web)

Scripts em `${CLAUDE_SKILL_DIR}/scripts/`. Usam o Playwright e o axe-core do projeto, se existirem; senão, os da pasta da skill.

Preparar uma vez por máquina:

```bash
npm install --prefix "${CLAUDE_SKILL_DIR}"
npx --prefix "${CLAUDE_SKILL_DIR}" playwright install chromium
```

Capturar e comparar (rodar na raiz do projeto, com o servidor de dev no ar ou apontando para um `.html`):

```bash
node "${CLAUDE_SKILL_DIR}/scripts/shoot.mjs" --url http://localhost:4321 --pages /,/contato --label before
# ... fazer as mudanças ...
node "${CLAUDE_SKILL_DIR}/scripts/shoot.mjs" --url http://localhost:4321 --pages /,/contato --label after
node "${CLAUDE_SKILL_DIR}/scripts/shoot.mjs" --compare out/before out/after
```

- Saída: `out/<label>/<pagina>-<largura>.png` (página inteira) e `out/compare/` lado a lado, na mesma escala.
- `--widths 360,1440` no modo rápido. Padrão: `360,768,1440`.

Checar:

```bash
node "${CLAUDE_SKILL_DIR}/scripts/check.mjs" --url http://localhost:4321 --pages /,/contato --src src
```

- No navegador, por página e largura: axe-core (WCAG 2.1 AA), alvos de toque < 44 px (larguras ≤ 480), rolagem horizontal, texto cortado sem reticências, foco visível navegando com Tab.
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

2. Capturar o "depois" e gerar o `--compare`. OLHAR as imagens de `out/compare/`.
3. Dar nota de 1 a 10 em (respeitando os tetos do passo 1):
   - hierarquia visual (o olho sabe onde ir primeiro?)
   - legibilidade em tela de celular
   - consistência (tokens, componentes, alinhamento)
   - espaçamento e ritmo
   - estados e feedback (hover, foco, erro, vazio, carregando)
   - acessibilidade (contraste, foco, tamanho de alvo ≥ 44 px)
   - fidelidade à marca
   - qualidade do movimento (se houver)
4. Corrigir os 3 piores problemas, começando pelas falhas automáticas. Repetir até todas as notas serem 8+ (respeitando o limite de rodadas do modo).
5. Só então apresentar, com o antes/depois e a tabela de notas final. Citar o resultado do `check.mjs` (passou ou o que ficou).

## 7. Regras gerais

- Manter o CLAUDE.md do projeto atualizado a cada decisão de design (tokens, fontes, cor de destaque, componentes), sem precisar pedir.
- Screenshots, comparações e `check.json` vão em `out/` e não são versionados (adicionar `out/` ao `.gitignore`).
- Mudanças grandes vão em etapas pequenas e verificáveis. Nunca reescrever tudo de uma vez.
