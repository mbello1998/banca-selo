---
name: banca-selo
description: Use quando o usuário invocar /banca-selo ou pedir para "passar a banca", "avaliar o projeto", "revisar o sistema inteiro", "melhorar qualidade geral" ou "ver o que está ruim no projeto" sem especificar se quer design, backend ou auditoria.
---

# Banca-selo · entrada única

Ponto de entrada único do ecossistema **Banca-Selo** (`design`, `backend`, `auditoria`).
Faz reconhecimento leve do projeto, pergunta qual pilar passar primeiro, mostra uma triagem rápida com grade conservadora e **só inicia o fluxo normal após o aceite do usuário**.

## Passo 1 — Analisar o projeto (< 1 s, sem executar código)

Rode na raiz do projeto:

```bash
node "${CLAUDE_SKILL_DIR}/scripts/triagem.mjs"
```

(`${CLAUDE_SKILL_DIR}` = pasta deste `SKILL.md`; se não expandir, use `~/.claude/skills/banca-selo` no Claude Code ou `~/.gemini/config/plugins/claude-skills/skills/banca-selo` no Antigravity.)

O script identifica o perfil:
- `frontend` (HTML/CSS/React/Vue/Astro/Svelte/Tailwind/Flutter/RN)
- `backend` (APIs, rotas, Express/Fastify/FastAPI/Django/Go/Rust/SQL/workers)
- `fullstack` (frontend + backend)
- `geral` (CLI, scripts, docs, infra/Docker/CI)

## Passo 2 — Perguntar qual skill passar primeiro

Apresente o perfil detectado e pergunte ao usuário (via `ask_question` quando disponível) qual pilar quer passar primeiro, mostrando apenas os aplicáveis:
- `frontend` → `banca-selo-design` ou `banca-selo-auditoria`
- `backend` → `banca-selo-backend` ou `banca-selo-auditoria`
- `fullstack` → `banca-selo-design`, `banca-selo-backend` ou `banca-selo-auditoria`
- `geral` → `banca-selo-auditoria` ou `banca-selo-backend`

## Passo 3 — Verificação rápida ("olhar por cima") e grade conservadora

Após a escolha, rode **somente** a triagem rápida do pilar escolhido (sem editar arquivos, sem subir servidor, sem rodar suíte completa, `bench`, `mutate` nem avaliador cego):

```bash
node "${CLAUDE_SKILL_DIR}/scripts/triagem.mjs" --pilar <design|backend|auditoria> --out out/triagem.json --historico
```

Opcionalmente, se quiser complementar em segundos:
- `design` (só se já houver `.html` local ou servidor rodando): `node "${CLAUDE_SKILL_DIR}/../banca-selo-design/scripts/check.mjs" --rapido --url <url> --src .`
- `backend`: `node "${CLAUDE_SKILL_DIR}/../banca-selo-backend/scripts/check.mjs" --rapido`
- `auditoria`: `node "${CLAUDE_SKILL_DIR}/../banca-selo-auditoria/scripts/audit.mjs" --rapido`

Mostre ao usuário:
1. **Pontos ruins encontrados** (curto e factual, com `arquivo:linha` ou contagem).
2. **Grade conservadora de pontuação** (`Critério | Achado | Estimativa atual | Alvo realista`), deixando explícito que é **estimativa inicial da triagem** (nunca prometer nota `10` na triagem).
3. **Histórico e backup seguro:** informe que o snapshot, o backup sem segredos/`node_modules` e o comparativo ficaram salvos em `out/historico/GUIA.md`.

## Passo 4 — Pedir aceite antes do fluxo normal

Pergunte claramente: *"Quer que eu siga com o fluxo normal da `banca-selo-<pilar>` para corrigir esses pontos?"*

- **Não** edite código nem rode o loop de 4 rodadas antes do aceite.
- Com o aceite, carregue o `SKILL.md` da skill escolhida (`banca-selo-design`, `banca-selo-backend` ou `banca-selo-auditoria`) e siga o fluxo normal dela.
- Ao final de cada rodada normal, salve o novo comparativo em `out/historico/GUIA.md` com:

```bash
node "${CLAUDE_SKILL_DIR}/scripts/historico.mjs" --in <out/check.json|out/check-backend.json|out/audit.json>
```
