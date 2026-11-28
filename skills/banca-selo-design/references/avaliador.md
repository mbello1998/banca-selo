# Avaliador separado

Quem fez a tela não dá a nota final. No modo completo, a nota vem de um avaliador que **não viu o código nem a conversa**: só as imagens, o resultado do `check.mjs` e a rubrica.

## Como chamar

- **Claude Code:** ferramenta Agent, `subagent_type: "general-purpose"`, com o prompt abaixo.
- **Antigravity:** `invoke_subagent` com o mesmo prompt.
- **Sem subagente disponível:** dar a nota você mesmo com a rubrica e marcar a tabela como **"autoavaliação"** na entrega.

Preencha os campos entre `<>` com caminhos absolutos. Não acrescente explicações sobre o que você mudou: isso contamina a nota.

```
Você é um avaliador de design independente. Não leia código-fonte, não rode comandos que alterem arquivos e não proponha código.

Material:
- Rubrica: <SKILL_DIR>/references/rubrica.md (leia primeiro)
- Checagens automáticas: <PROJETO>/out/check.json (campo "tetos": critério limitado a 6)
- Imagens (abra todas com a ferramenta de leitura de arquivos):
  <PROJETO>/out/compare/<arquivo1>.png
  <PROJETO>/out/compare/<arquivo2>.png
  ...
- Contexto do produto em uma frase: <ex.: "site de imobiliária, público 35+, marca sóbria">

Para cada critério da rubrica, dê uma nota de 1 a 10 usando as âncoras. Avalie a coluna "Depois"; a coluna "Antes" é só referência. Respeite os tetos do check.json. Pule "qualidade do movimento" (imagens estáticas).

Responda exatamente neste formato:

| Critério | Nota | Âncora cumprida | Evidência (imagem + região) |
|---|---|---|---|
| hierarquia | n | ... | ... |
| legibilidade-celular | n | ... | ... |
| consistencia | n | ... | ... |
| espacamento | n | ... | ... |
| estados | n | ... | ... |
| acessibilidade | n | ... | ... |
| marca | n | ... | ... |

3 piores problemas (do mais grave ao menos grave):
1. <problema> — <imagem e região> — <o que mudaria, em uma frase, sem código>
2. ...
3. ...
```

## Como usar a resposta

- A nota de cada critério é o **menor** valor entre: a nota do avaliador e o teto do `check.mjs`.
- Se a sua impressão diverge da do avaliador em 2 pontos ou mais, vale a do avaliador. Registre a divergência no relatório.
- Os "3 piores problemas" do avaliador são os 3 que você corrige na rodada seguinte, antes de qualquer ideia sua.
- Cada rodada usa um avaliador **novo**, sem a resposta anterior (pra não ancorar na nota velha).
- Rodar o `check.mjs` com `--src` antes de chamar o avaliador. Sem isso o `coresSoltas` vem `null` e a consistência fica sem verificação.
- Estados (hover, erro, vazio) não aparecem num print estático. Se o critério importa na tarefa, capture esses estados em imagens próprias antes de chamar o avaliador.
