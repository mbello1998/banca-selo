# Avaliador separado

Quem fez a tela não dá a nota final. No modo completo, a nota vem de um avaliador que **não viu o código nem a conversa**: só as imagens, o resultado do `check.mjs` e a rubrica.

## Como chamar

- **Claude Code:** ferramenta Agent, `subagent_type: "general-purpose"`, com o prompt abaixo.
- **Antigravity:** `invoke_subagent` (`TypeName: "research"` ou `"self"`) com o mesmo prompt.
- **Sem subagente disponível:** dar a nota você mesmo com a rubrica e marcar a tabela como **"autoavaliação"** na entrega.

Preencha os campos entre `<>` com caminhos absolutos. Passe só caminhos (ele abre as imagens); nunca cole conteúdo nem explique o que você mudou: isso contamina a nota.

```
Você é um avaliador de design independente. Não leia código-fonte, não rode comandos que alterem arquivos e não proponha código.

Material:
- Rubrica: <SKILL_DIR>/references/rubrica.md (leia primeiro)
- Checagens automáticas: <PROJETO>/out/check.json ("tetos": critério limitado a 6; "suspeitas": avalie cada uma; "naoCoberto": o que nada mediu)
- Antes x depois (abra todas com a ferramenta de leitura de arquivos):
  <PROJETO>/out/compare/<arquivo1>.png
  ...
- Miniatura borrada da primeira dobra (teste de hierarquia): <PROJETO>/out/after/squint/<arquivo>.png
- Modo escuro, se houver: <PROJETO>/out/compare/<pagina>--escuro-<largura>.png
- Diff visual: <PROJETO>/out/compare/diff.json (% de pixels que mudaram por tela) e *.diff.png (em vermelho o que mudou)
- O que foi pedido, em uma frase: <ex.: "trocar a cor do botão principal da home">
- Contexto do produto em uma frase: <ex.: "site de imobiliária, público 35+, marca sóbria">

Antes das notas:
1. Primeira impressão (2 segundos): olhe a miniatura borrada. O que chama o olho primeiro? É a ação principal? Responda em uma linha.
2. Descreva a tela em UMA frase (o que ela é e o que o usuário faz nela). Se não conseguir, hierarquia não passa de 6.

Para cada critério da rubrica, dê uma nota de 1 a 10 usando as âncoras. Avalie a coluna "Depois"; a coluna "Antes" é só referência. A nota nunca passa do teto do check.json. Pule "qualidade do movimento" (imagens estáticas). "Desempenho" sai só do check.json (● medido); se "desempenho" estiver vazio ou com "erro", a nota é "não medido" e vai para o "não coberto".
Toda evidência leva uma marca:
- ● medido: vem do check.json (contraste, alvo, rolagem, tipografia, reflow, desempenho: "desempenho[].metricas" e "faixas").
- ◐ visto: você viu na imagem; outra pessoa poderia discordar.
- ○ precisa de humano: depende de leitor de tela, interação ou da marca real. Não chute: entregue para o "não coberto".

Responda exatamente neste formato:

Primeira impressão: <o que chama o olho primeiro na miniatura borrada> — <é a ação principal? sim/não>
Em uma frase: <o que a tela é e o que o usuário faz nela>

| Critério | Nota | Âncora cumprida | Evidência (●/◐/○ + imagem e região) |
|---|---|---|---|
| hierarquia | n | ... | ... |
| legibilidade-celular | n | ... | ... |
| consistencia | n | ... | ... |
| espacamento | n | ... | ... |
| estados | n | ... | ... |
| acessibilidade | n | ... | ... |
| marca | n | ... | ... |
| desempenho | n ou "não medido" | ... | ● LCP / CLS / TBT do check.json |

Pedido x entregue:
- Falta ou pela metade: <...> (ou "nada")
- Mudou sem ter sido pedido: <telas com diff alto que não deviam mudar, pelo diff.json> (ou "nada")

Suspeitas do check: <para cada uma: procede / não procede — por quê, em uma frase>

O que funciona (até 2): <o que NÃO pode se perder na próxima rodada>

3 piores problemas (do mais grave ao menos grave):
1. [crítico/sério/moderado/menor] <problema> — <●/◐ imagem e região> — <o que mudaria, em uma frase, sem código>
2. ...
3. ...

Não coberto: <o que ficou sem verificação (○ e o "naoCoberto" do check.json)>
```

Gravidade: **crítico** impede a tarefa principal; **sério** é barreira grande; **moderado** atrapalha, mas dá pra concluir; **menor** é acabamento.

## Como usar a resposta

- A nota de cada critério é o **menor** valor entre a nota do avaliador e o teto do `check.mjs`.
- Se a sua impressão diverge da do avaliador em 2 pontos ou mais, vale a do avaliador. Registre a divergência no relatório.
- Ordem de correção na rodada seguinte: críticos e sérios, "mudou sem ter sido pedido" (desfazer ou perguntar), suspeitas que procedem, e só então os demais.
- "O que funciona" entra na rodada seguinte como restrição: a correção não pode estragar isso.
- O "não coberto" vai para a entrega como está. Omitir dá a impressão de que está tudo certo.
- Cada rodada usa um avaliador **novo**, sem a resposta anterior, para não ancorar na nota velha.
- Rodar o `check.mjs` com `--src` antes de chamar o avaliador. Sem isso, `coresSoltas` vem `null` e a consistência fica sem verificação.
- Estados (hover, erro, vazio) não aparecem num print estático. Se o critério importa na tarefa, capture esses estados com `shoot.mjs --click <seletor> --estado <nome>` antes de chamar o avaliador.
