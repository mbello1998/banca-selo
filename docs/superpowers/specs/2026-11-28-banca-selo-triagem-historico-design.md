# Design: Entrada única `banca-selo`, triagem rápida, grade conservadora e histórico

**Data:** 2026-11-28

## Objetivo

Permitir que qualquer skill do ecossistema (`banca-selo`, `banca-selo-design`, `banca-selo-backend`, `banca-selo-auditoria`) funcione em uma chamada com:
1. Análise automática leve do projeto (`frontend`, `backend`, `fullstack` ou `geral`).
2. Pergunta sobre qual skill passar primeiro (no roteador `/banca-selo`).
3. Verificação rápida ("olhar por cima", sem aprofundar), exibindo pontos ruins e grade conservadora (`estimativa atual` vs `alvo realista`, sem prometer `10`).
4. Salvamento automático de snapshot, backup seguro (sem segredos/`node_modules`) e guia comparativo em `out/historico/GUIA.md` (daonde saiu → o que entrou → o que saiu → ponto de restauração).
5. Aceite explícito do usuário antes de iniciar o fluxo normal (edições, servidor, `bench`, `mutate`, 4 rodadas, avaliador cego). Exceção: disparo automático pós-edição da regra `always_on` ao fim de tarefa de UI já pedida.

## Arquitetura

- **Nova skill:** `skills/banca-selo/` (`SKILL.md` + `scripts/triagem.mjs` + `scripts/historico.mjs` + `tests/banca-selo.test.mjs`).
- **Módulos compartilhados:** `triagem.mjs` e `historico.mjs` ficam com fonte única em `skills/banca-selo-auditoria/scripts/comum/` e são sincronizados via `tools/sync-comum.mjs` para `banca-selo-backend` e `banca-selo` (e `banca-selo-design` usa `scripts/triagem.mjs` / `historico.mjs` ou lê via `banca-selo` / cópia sincronizada).
- **Modo `--rapido` nos scripts:**
  - `banca-selo-auditoria/scripts/audit.mjs --rapido`: equivale a `--sem-executar --skip testes,tipos,lint,audit,historico` (leitura estática rápida de segredos, arquivos sensíveis, sharp edges, Docker/CI/docs, < 2 s).
  - `banca-selo-backend/scripts/check.mjs --rapido`: equivale a `--sem-executar --skip testes,tipos,lint,audit` (detecta stacks/testes configurados, segredos, debug e suspeitas OWASP estáticas, < 1 s).
  - `banca-selo-design/scripts/check.mjs --rapido`: equivale a `--no-perf --widths 360 --no-dark` (checagem leve de 1 largura + tokens, sem Web Vitals lento), complementada pela varredura estática de `triagem.mjs` quando não houver URL no ar.
- **Histórico (`out/historico/`):**
  - `out/historico/<AAAAMMDD-HHMMSS>-<skill>/resumo.json` + `backup/` (`git-ref.txt`, `diff.patch` filtrado sem segredos, cópia opcional de arquivos modificados filtrados por `SKIP_SEGREDO` e sem `node_modules`).
  - `out/historico/GUIA.md`: comparação automática contra o snapshot anterior (`estimativa antes → depois`, `o que saiu`, `o que entrou`, `o que permanece`, `backup`).
