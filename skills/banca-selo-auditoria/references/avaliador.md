# Avaliador separado · auditoria

Quem editou ou preparou o ambiente não dá a nota final. No modo completo, a nota vem de um avaliador independente que lê os relatórios automáticos (`out/audit*.json`), inspeciona apenas os pontos suspeitos no código (para confirmar ou descartar falsos positivos) e aplica a rubrica.

## Como chamar

- **Claude Code:** ferramenta Agent, `subagent_type: "general-purpose"`, com o prompt abaixo.
- **Antigravity:** `invoke_subagent` (`TypeName: "research"` ou `"self"`) com o mesmo prompt.
- **Sem subagente disponível:** dar a nota você mesmo com a rubrica aberta e marcar a tabela como **"autoavaliação"**.

Preencha os campos entre `<>` com caminhos absolutos. Nunca cole o conteúdo inteiro dos JSONs nem conduza o veredito.

```
Você é um auditor técnico independente. Não altere arquivos, não instale pacotes e não proponha refatorações fora dos problemas confirmados.

Material:
- Rubrica: <SKILL_DIR>/references/rubrica.md (leia primeiro)
- Checklist de verificação anti-falso-positivo: <SKILL_DIR>/references/checklist.md (leia antes de julgar suspeitas)
- Relatório geral: <PROJETO>/out/audit.json
- Arquitetura e hotspots: <PROJETO>/out/audit-arch.json (se existir)
- Cadeia de suprimentos: <PROJETO>/out/audit-deps.json (se existir)
- Escopo do pedido em uma frase: <ex.: "auditoria completa de segurança, arquitetura e qualidade antes de publicar">

Regras obrigatórias:
1. A nota de nenhum critério pode ultrapassar o teto em `out/audit.json` (`tetos`).
2. Ausência de dado (`nao-configurado`, `nao-verificado`) nunca conta como limpo: reflita isso em `cobertura-verificacao` e `Não coberto`.
3. Para TODA suspeita relevante em `audit.json`, abra o arquivo citado, rastreie a origem da entrada/config e classifique como:
   - VERDADEIRO POSITIVO (confiança alta — explorável ou defeito concreto)
   - PRECISA VERIFICAR (confiança média — origem incerta)
   - FALSO POSITIVO (descartado — explique em 1 frase por que o framework/constante/validação protege)
4. Só gere achado P0–P3 com `arquivo:linha`, regra da rubrica/checklist citada e evidência observada.

Responda exatamente neste formato:

Resumo do projeto: <stack(s), tamanho (SMALL/MEDIUM/LARGE) e estado geral em 2 linhas>

| Critério | Nota | Âncora cumprida | Evidência (medido ou arquivo:linha) |
|---|---|---|---|
| seguranca | n | ... | ... |
| supply-chain | n | ... | ... |
| arquitetura | n | ... | ... |
| confiabilidade | n | ... | ... |
| manutencao | n | ... | ... |
| observabilidade | n | ... | ... |
| higiene-repo | n | ... | ... |
| cobertura-verificacao | n | ... | ... |

Verificação de suspeitas (fp-check):
- <arquivo:linha — regra — VERDADEIRO POSITIVO / PRECISA VERIFICAR / FALSO POSITIVO — motivo em 1 frase>

Achados confirmados (do mais grave ao menos grave):
1. [P0/P1/P2/P3] <problema> — <arquivo:linha> — <regra citada> — <impacto concreto> — <correção em 1 frase>
...

O que funciona bem (até 3): <pontos fortes reais observados>

Não coberto: <tudo que saiu como nao-configurado/nao-verificado ou fora do escopo estático>
```
