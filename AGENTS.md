# Regras do Projeto · banca-selo

## Regra padrão obrigatória: Linha do tempo sempre atualizada

Sempre que qualquer alteração, correção, arte visual ou nova funcionalidade for feita neste repositório:

1. **Atualize `docs/marcos.json`** incluindo ou ajustando o marco correspondente (`de`, `ate`, `skill`, `titulo`, `detalhe`).
2. **Recalcule uso e gere os SVGs + tabela do README**:
   - Rode `node tools/medir-uso.mjs --sessoes <ids> --antigravity <ids> --antigravity-sub <ids>` (atualizando `docs/linha-do-tempo.json` e `docs/uso.json`).
   - Rode `node tools/linha-do-tempo.mjs` (atualiza `assets/linha-do-tempo.svg`, `assets/linha-do-tempo-mobile.svg` e o bloco automático em `README.md`).
3. **Atualize o detalhamento narrativo** em `README.md` (`## Linha do tempo`) e `CHANGELOG.md`.
4. **Envie junto no mesmo commit** — nunca altere código, skills ou visual sem mandar junto a atualização da linha do tempo.

## Código compartilhado e qualidade

- O `BLOCO COMUM` em `scripts/_lib.mjs`, `scripts/comum/`, `tests/lint.mjs` e `tests/_helpers.mjs` tem origem única em `skills/banca-selo-auditoria/`. Após editar, rode `node tools/sync-comum.mjs` e `node tools/sync-comum.mjs --check`.
- Rode os testes e lint de todas as skills alteradas antes de commitar.
