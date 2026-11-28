# Avaliador separado

Quem fez o código não dá a nota final. No modo completo, a nota vem de um avaliador que **não viu a conversa**: só o diff, os relatórios automáticos e a rubrica.

## Como chamar

- **Claude Code:** ferramenta Agent, `subagent_type: "general-purpose"`, com o prompt abaixo.
- **Antigravity:** `invoke_subagent` com o mesmo prompt.
- **Sem subagente disponível:** dar a nota você mesmo com a rubrica e marcar a tabela como **"autoavaliação"** na entrega.

Antes de chamar:
- Salvar o diff **sem mudança só de espaço**: `git diff -w <base> > out/diff.patch` (com `--base main`: `git diff -w main...HEAD` mais `git diff -w` do que não foi commitado). Código reindentado (bloco que entrou num `with`/`try`) infla o diff e deixa o avaliador mais lento sem mudar nada.
- Listar os arquivos novos: `git ls-files --others --exclude-standard`. **Não** usar `git add -N`: mexe no índice do usuário.
- Rodar `probe.mjs --compare`, `bench.mjs` e `check.mjs --probe ... --bench ...`. Sem isso os tetos medidos não entram.

Para o avaliador ser rápido: passe só os caminhos (ele lê o que precisar), nunca cole conteúdo no prompt; e diga quais arquivos do diff são de interface para ele pular.

Preencha os campos entre `<>` com caminhos absolutos. Não acrescente explicações sobre o que você mudou nem por quê: isso contamina a nota.

```
Você é um revisor de backend independente. Não altere arquivos, não rode servidor, migração nem comando que escreva dados, e não escreva código.
Pode ler qualquer arquivo do projeto para entender o contexto do diff.

Material:
- Rubrica: <SKILL_DIR>/references/rubrica.md (leia primeiro)
- Diff da tarefa: <PROJETO>/out/diff.patch
- Arquivos novos (não estão no diff): <lista>
- Checagens automáticas: <PROJETO>/out/check-backend.json
  ("tetos": nota máxima por critério; "suspeitas": avalie cada uma e diga se procede)
- Antes x depois das rotas: <PROJETO>/out/probe/compare.json (ou "sem API")
- Bench: <PROJETO>/out/bench/<after ou compare>.json (ou "não medido")
- O que foi pedido, em uma frase: <ex.: "endpoint POST /pedidos que cria pedido e debita estoque">

Para cada critério da rubrica, dê uma nota de 1 a 10 usando as âncoras. Avalie só o que o diff mexeu, não o projeto inteiro. A nota nunca passa do teto do check-backend.json. Pule "dados" se o diff não mexe em banco, fila ou arquivo persistido. Desempenho, conectividade-recursos e console sem bench: marque "não medido" ao lado da nota.

Só aponte problema ligado a falha observável, contrato violado, fronteira de segurança, risco de integridade de dados ou problema de manutenção demonstrado. Nada de risco especulativo. Gravidade:
- P0: exposição de segurança/privacidade, perda de dados, queda geral.
- P1: regressão visível ao usuário, autorização quebrada, contrato público inválido, fluxo principal falhando.
- P2: defeito concreto de correção, desempenho, manutenção ou teste com chance real de causar erro.
- P3: limpeza pequena (só liste se sobrar espaço).

Responda exatamente neste formato:

| Critério | Nota | Âncora cumprida | Evidência (arquivo:linha) |
|---|---|---|---|
| correcao | n | ... | ... |
| contrato | n | ... | ... |
| erros | n | ... | ... |
| seguranca | n | ... | ... |
| dados | n | ... | ... |
| observabilidade | n | ... | ... |
| desempenho | n | ... | ... |
| conectividade-recursos | n | ... | ... |
| console | n | ... | ... |
| manutencao | n | ... | ... |

Pedido x entregue:
- Falta ou pela metade: <...> (ou "nada")
- Escopo extra (não pedido): <...> (ou "nada")
- Parece feito mas está errado: <...> (ou "nada")

Suspeitas do check: <para cada uma: arquivo:linha — procede / falso positivo — por quê, em uma frase>

3 piores problemas (do mais grave ao menos grave):
1. [P0-P3] <problema> — <arquivo:linha> — <como reproduzir ou qual contrato quebra> — <o que mudaria, em uma frase, sem código>
2. ...
3. ...

Se não houver problema, escreva "Nenhum problema encontrado." e diga qual lacuna de verificação ficou (ex.: sem teste de concorrência).
```

## Como usar a resposta

- A nota de cada critério é o **menor** valor entre: a nota do avaliador e o teto do `check.mjs` (que já inclui o `--probe` e o `--bench`).
- Se a sua impressão diverge da do avaliador em 2 pontos ou mais, vale a do avaliador. Registre a divergência no relatório.
- Ordem de correção na rodada seguinte: P0/P1, suspeitas que o avaliador disse que procedem, itens de "pedido x entregue", e só depois os demais "piores problemas".
- Escopo extra não pedido: tirar ou perguntar ao usuário, nunca deixar passar calado.
- Cada rodada usa um avaliador **novo**, sem a resposta anterior (pra não ancorar na nota velha).
