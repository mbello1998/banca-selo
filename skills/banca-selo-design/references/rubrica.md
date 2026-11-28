# Rubrica da banca-selo · design

Âncoras para dar nota sem chute. Use a âncora mais alta que a tela cumpre **por inteiro**. Se cumpre o 8 e só parte do 10, a nota é 8 ou 9.
Os tetos do `check.mjs` vêm antes de tudo: critério com falha automática não passa de 6.

## Hierarquia visual
- **4** — Vários elementos disputam atenção; não dá pra dizer qual é a ação principal.
- **6** — Existe um título claro, mas a ação principal se confunde com ações secundárias.
- **8** — Um ponto focal só; a ação principal é achada em menos de 2 s; secundárias visivelmente mais fracas.
- **10** — A ordem de leitura (focal → apoio → ação) é óbvia mesmo com a tela borrada ou em miniatura (`out/after/squint/`), e a tela se explica em uma frase.

## Legibilidade em tela de celular (360 px)
- **4** — Texto < 14 px, linhas encostando na borda ou conteúdo vazando da tela.
- **6** — Lê, mas com esforço: corpo pequeno, linhas longas demais ou blocos espremidos.
- **8** — Corpo ≥ 16 px, entrelinha ≥ 1.4, margem lateral ≥ 16 px, nada cortado nem vazando, reflow em 320 px sem rolar de lado.
- **10** — Escala tipográfica reorganizada para o celular (não só encolhida); leitura confortável com uma mão.

## Consistência
- **4** — Cada seção parece de um site diferente: cores, raios e botões variam sem motivo.
- **6** — Base consistente, mas com 3 ou mais exceções visíveis (botão diferente, cinza fora da paleta, raio solto).
- **8** — Tudo sai dos tokens; componentes iguais têm a mesma aparência em todas as telas; no máximo 1 exceção justificável.
- **10** — Dá pra deduzir o sistema (escala, paleta, raios) só olhando as telas.

## Espaçamento e ritmo
- **4** — Espaços aleatórios; elementos colados ou soltos demais; alinhamentos quebrados.
- **6** — Respeita uma escala, mas o ritmo vertical oscila entre seções ou os grupos não se separam.
- **8** — Escala fixa aplicada; itens relacionados mais próximos que os não relacionados; bordas alinhadas a um grid.
- **10** — O espaço comunica a estrutura sozinho: dá pra entender os agrupamentos sem linhas nem fundos.

## Estados e feedback
- **4** — Só existe o estado padrão.
- **6** — Hover e foco existem; faltam erro, vazio, carregando ou desabilitado onde se aplicam.
- **8** — Todos os estados que a tela pode ter estão desenhados e distinguíveis sem depender só de cor.
- **10** — Os estados também explicam o que fazer (erro diz como corrigir; vazio oferece a próxima ação).

## Acessibilidade
- **4** — Contraste reprovado em texto de corpo ou elementos inalcançáveis pelo teclado.
- **6** — Passa no contraste, mas com alvos pequenos, foco fraco ou imagens sem texto alternativo.
- **8** — `check.mjs` limpo; foco visível e bem contrastado; ordem de Tab segue a ordem visual.
- **10** — Também funciona com zoom de 200%, `prefers-reduced-motion` e leitor de tela (rótulos e landmarks certos).

## Fidelidade à marca
- **4** — Visual genérico de template; trocando o logo, servia pra qualquer empresa.
- **6** — Usa as cores e fontes da marca, mas a composição é genérica.
- **8** — Cor, tipografia e tom de voz da marca aparecem em decisões de layout, não só na paleta.
- **10** — Reconhecível como a marca mesmo sem o logo na tela.

## Qualidade do movimento (só se houver)
- **4** — Animação atrasa a ação, trava ou entra em tudo do mesmo jeito.
- **6** — Suave, mas decorativa: não explica nada da mudança de estado.
- **8** — Cada animação explica uma mudança (origem, destino, causa); duração 150–400 ms; respeita `prefers-reduced-motion`.
- **10** — Interrompível, com a mesma linguagem de curva e tempo em todo o produto.
