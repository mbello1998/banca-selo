---
name: contrato-de-estilo
description: Contrato de estilo para melhorar o design de qualquer interface — site, app web, app mobile ou programa desktop — sem quebrar o que funciona. Mapeia o sistema visual atual, extrai tokens, corrige componentes e telas, e só entrega depois de um loop de screenshots antes/depois com notas 1–10 até tudo ficar 8+. Use SEMPRE ao terminar qualquer trabalho que mexa em interface (tela, página, componente, estilo) em qualquer projeto, antes de declarar pronto. Use também quando o usuário pedir "melhora o design", "deixa mais bonito", "dá um upgrade visual", "aplica o contrato de estilo" ou invocar /contrato-de-estilo.
---

# Contrato de estilo

Melhoria de design para qualquer interface: site, app web, app mobile ou programa desktop.
O objetivo é elevar o visual e a experiência sem quebrar o que já funciona.

## 0. Padrão de entrega (sempre ativo)

Este contrato é o padrão de qualidade de todo projeto. Ao terminar uma tarefa que altere qualquer interface:

1. Não declarar "pronto" ainda.
2. Rodar o loop da seção 5 nas telas afetadas pela tarefa (não no projeto inteiro).
3. Se alguma nota ficar abaixo de 8, corrigir antes de entregar.
4. Entregar com a tabela de notas final e o antes/depois.

Tarefas sem interface (backend, script, config) não passam pelo loop.

## 1. Antes de mexer em qualquer coisa

1. Identificar o tipo de projeto: site estático, framework web (React, Vue, Astro, Next...), mobile (Flutter, React Native, SwiftUI, Compose) ou desktop (Electron, Qt, WPF, Tauri...).
2. Descobrir como rodar e como capturar a tela:
   - Web: servidor local + Playwright/Chromium headless para screenshots.
   - Mobile: emulador/simulador ou preview do framework.
   - Desktop: rodar o app e capturar a janela.
3. Mapear o sistema visual atual: fontes, cores, espaçamentos, raios, sombras, componentes repetidos.
4. Registrar o estado "antes" com screenshots em `out/before/` (desktop e celular, quando couber).

## 2. Rotas de melhoria

- **Rota A — Tokens primeiro:** extrair cores, tipografia, espaçamento e raios para variáveis (CSS custom properties, theme do framework, resources do app). Depois trocar valores soltos pelos tokens.
- **Rota B — Componente por componente:** botões, inputs, cards, navegação, tabelas, modais. Cada um com todos os estados: padrão, hover, foco, ativo, desabilitado, carregando, vazio, erro.
- **Rota C — Tela por tela:** hierarquia, ritmo vertical, alinhamento a um grid, respiro entre seções.
- **Movimento (opcional):** só onde ajuda a entender a mudança de estado. Respeitar `prefers-reduced-motion`.

Ordem padrão: A → B → C. Movimento por último.

## 3. Contrato

- Um sistema de tokens é a única fonte de verdade. Nenhuma cor, tamanho ou espaçamento solto no código.
- Escala de espaçamento fixa (ex.: 4/8/12/16/24/32/48/64). Escala tipográfica fixa (5 a 7 tamanhos).
- Não mudar lógica, rotas, dados nem comportamento. Só apresentação, salvo pedido explícito.
- Toda mudança precisa funcionar em tela pequena (360 px) e grande (1440 px+), ou nos tamanhos de janela do app.
- Contraste mínimo WCAG AA (4.5:1 texto, 3:1 elementos grandes e de UI). Foco visível sempre.

## 4. Visual

- Defaults proibidos: gradiente roxo/azul genérico, tudo centralizado, cards idênticos em grade sem hierarquia, glassmorphism sem motivo, sombras pesadas em tudo, ícones decorativos sem função, tudo entrando com fade.
- Uma fonte display, uma fonte de texto/UI. Uma cor de destaque, a menos que a marca defina outra coisa.
- Cada tela precisa ter um ponto focal claro e uma ação principal óbvia.
- Densidade adequada ao uso: app de trabalho é mais denso; site de marca respira mais.

## 5. Loop antes de mostrar qualquer coisa

1. Capturar screenshots de cada tela alterada (desktop + celular) em `out/after/` e OLHAR para elas lado a lado com o "antes".
2. Dar nota de 1 a 10 em:
   - hierarquia visual (o olho sabe onde ir primeiro?)
   - legibilidade em tela de celular
   - consistência (tokens, componentes, alinhamento)
   - espaçamento e ritmo
   - estados e feedback (hover, foco, erro, vazio, carregando)
   - acessibilidade (contraste, foco, tamanho de alvo ≥ 44 px)
   - fidelidade à marca
   - qualidade do movimento (se houver)
3. Corrigir os 3 piores problemas. Repetir até todas as notas serem 8+.
4. Só então apresentar, com o antes/depois e a tabela de notas final.

## 6. Regras gerais

- Manter o CLAUDE.md do projeto atualizado a cada decisão de design (tokens, fontes, cor de destaque, componentes), sem precisar pedir.
- Screenshots e capturas intermediárias vão em `out/` e não são versionados (adicionar `out/` ao `.gitignore`).
- Mudanças grandes vão em etapas pequenas e verificáveis. Nunca reescrever tudo de uma vez.
