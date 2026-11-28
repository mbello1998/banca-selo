---
name: banca-selo-auditoria
description: Banca-selo de auditoria universal (irmã da banca-selo-design e banca-selo-backend) — audita qualquer repositório ou linguagem (Node/TS, Python, Go, Rust, Java, C#, PHP, Ruby, Swift, Docker/CI/IaC, monorepos) combinando checagens automáticas (segredos, sharp edges, supply chain, arquitetura/ciclos/duplicação, higiene de repo e infra), verificação anti-falso-positivo (source-to-sink) e rubrica 4/6/8/10 com avaliador independente; só dá o selo de entrega quando todas as notas chegam a 8+. Zero dependências, só Node 18+. Use quando o usuário pedir "audita o projeto", "auditoria completa", "auditoria de código", "auditoria de segurança", "revisa a arquitetura", "health check do repo", "passa na banca de auditoria" ou invocar /banca-selo-auditoria.
---

# Banca-selo · auditoria

Irmã universal de `banca-selo-design` e `banca-selo-backend`, feita para auditar **qualquer base de código** (web, backend, mobile, CLI, biblioteca, infra/CI, monorepo, multi-linguagem) de ponta a ponta.

O objetivo é separar **fato medido** de opinião, eliminar falsos positivos antes de acusar e só dar o selo quando todos os critérios chegam a **8+** (ou entregar o diagnóstico completo com o que trava cada nota).

## 0. Regra de ouro e posturas

1. **Ausência de dado nunca é laudo limpo.** Todo item sai como `passou`, `falhou`, `nao-configurado` ou `nao-verificado` (regra `supply-chain-risk-auditor`). Se não há testes ou lockfile, isso aparece explicitamente na cobertura e limita a nota.
2. **Rastreie antes de acusar (`fp-check`).** Padrão de texto (`suspeitas`) não é vulnerabilidade: confirme origem da entrada, proteção do framework e chamadores antes de reportar como problema real.
3. **Respeite o pedido — diagnóstico x correção:**
   - **Somente leitura ("audita", "faz um diagnóstico", "onde estão os problemas"):** NÃO edite código do projeto. Rode os scripts, chame o avaliador, verifique os achados e entregue o **Relatório da Banca** com notas, evidências e plano de ação priorizado.
   - **Correção ("audita e corrige", "passa na banca até 8+"):** rode o loop de correção até todas as notas chegarem a **8+** (máximo 4 rodadas).

## 1. Modos e escala

A profundidade adapta-se ao tamanho da base (`audit.mjs` / `arch.mjs` classificam automaticamente):

| Tamanho | Arquivos de código | Estratégia |
|---|---|---|
| **SMALL** | `< 20` | Leitura profunda de toda a base e dependências diretas |
| **MEDIUM** | `20 – 200` | Foco nos hotspots do git, módulos centrais (alto fan-in) e fronteiras |
| **LARGE** | `200+` | Cirúrgico: hotspots de risco, grafo de arquitetura, diffs e fronteiras externas |

| | Rápido | Completo |
|---|---|---|
| Quando | Auditoria de PR/diff (`--diff HEAD`/`--diff main`), pasta pequena, verificação pontual | Projeto inteiro, auditoria de segurança/arquitetura, entrega de release, pedido explícito |
| Scripts | `audit.mjs` (+ `deps.mjs` se mexeu em manifesto) | `audit.mjs` + `arch.mjs` + `deps.mjs` |
| Notas | Você mesmo, com a rubrica aberta e verificação `fp-check` | Avaliador separado (subagente cego), com `rubrica.md` e `checklist.md` |
| Rodadas | 1 rodada | Diagnóstico: 1 passada completa · Correção: até **4 rodadas** para notas 8+ |
| Entrega | Tabela de notas + cobertura + achados verificados | Tabela completa + mapa de arquitetura + P0–P3 verificados + falsos positivos descartados + não coberto |

Na dúvida entre os dois, use o completo em projetos médios/grandes e o rápido em diffs pequenos.
Se o projeto tem UI e backend ativos em desenvolvimento, esta skill cobre o repositório inteiro e pode chamar `banca-selo-design` (telas) e `banca-selo-backend` (APIs em execução) para medições ao vivo.

### Limite de rodadas (quando em modo correção)

Uma rodada = corrigir → `audit.mjs` + `arch.mjs` + `deps.mjs` → avaliador. Na 4ª rodada, se ainda houver nota < 8, **pare** e entregue com o relatório:

```
Parei na rodada 4 de 4.
Notas finais: <tabela>
Ainda abaixo de 8:
- <critério> (<nota>) — o que trava: <causa concreta> — o que resolveria: <decisão ou recurso que falta>
Evolução: rodada 1 <média> → 2 <média> → 3 <média> → 4 <média>
```

Pare antes da 4ª se duas rodadas seguidas não subirem nenhuma nota (falta decisão de negócio, credencial, ambiente ou reestruturação autorizada pelo usuário).

## 2. Ferramentas (zero dependências, Node 18+)

Scripts em `${CLAUDE_SKILL_DIR}/scripts/` (`${CLAUDE_SKILL_DIR}` = a pasta deste `SKILL.md`; se a variável não expandir, use o caminho real — no Claude Code `~/.claude/skills/banca-selo-auditoria`, no Antigravity `~/.gemini/config/plugins/claude-skills/skills/banca-selo-auditoria`). Rodar sempre na raiz do projeto.

### Auditoria geral (`audit.mjs`)

```bash
node "${CLAUDE_SKILL_DIR}/scripts/audit.mjs"                  # projeto inteiro
node "${CLAUDE_SKILL_DIR}/scripts/audit.mjs" --diff main      # só o que mudou contra main (merge-base)
node "${CLAUDE_SKILL_DIR}/scripts/audit.mjs" --src packages   # pasta(s) específica(s)
```

- Detecta automaticamente todas as stacks no repositório (Node/TS, Python, Go, Rust, Java/Kotlin, C#/.NET, PHP, Ruby, Swift, C/C++, Docker, Terraform, GitHub Actions) e roda em paralelo o que já estiver configurado (testes, tipos, lint, audit — nunca instala nada; cache por impressão digital e lockfile).
- Varre **segredos**, arquivos sensíveis (`.env`, `*.pem`, `id_rsa`, `token.json`, `credentials*.json`, `settings.local.json`) fora do `.gitignore`, marcadores de conflito de merge e sobras de debug.
- Detecta **suspeitas universais** sem limitar nota antes da verificação: injeção SQL/comando, desserialização insegura, XSS cru, path traversal, **sharp edges** (TLS desligado, `timeout=0`, CORS `*`, `catch` vazio, cripto fraca, flags perigosas de config), riscos em **Docker / GitHub Actions** (root, `:latest`, `pull_request_target`, script injection) e **higiene de documentação/agentes** (links quebrados em Markdown, allowlist `*`, arquivos gigantes).
- Marca `[entrada do usuario na linha]` quando há input externo direto na linha e aplica `banca:ok` para falsos positivos justificados.
- Saída: resumo no console + `out/audit.json`.

### Arquitetura e acoplamento (`arch.mjs`)

```bash
node "${CLAUDE_SKILL_DIR}/scripts/arch.mjs"                   # mapa completo + out/audit-arch.json + .mmd
node "${CLAUDE_SKILL_DIR}/scripts/arch.mjs" --src src         # escopo em pasta(s)
```

- Constrói o grafo de imports entre arquivos (JS/TS/Astro/Vue/Svelte, Python, Go, Rust, C#, PHP, Ruby) sem dependências externas.
- Calcula **ciclos de dependência**, **fan-in** (raio de explosão: arquivos mais importados), **fan-out** (módulos sobrecarregados), **arquivos órfãos** (sem quem importe, fora pontos de entrada/rotas/testes), **duplicação entre arquivos** (janelas normalizadas de 5 linhas), **deriva de casing** (`camelCase` vs `snake_case`) e **hotspots de risco** no git (`churn × tamanho × commits de fix/sec`).
- Gera `out/audit-arch.json` e `out/audit-arch.mmd` (diagrama Mermaid pronto para abrir ou embutir no relatório).

### Cadeia de suprimentos e dependências (`deps.mjs`)

```bash
node "${CLAUDE_SKILL_DIR}/scripts/deps.mjs"                   # manifestos, lockfiles e scripts de install
```

- Lê `package.json` + lockfiles (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`), `requirements*.txt` / `pyproject.toml` / `poetry.lock` / `uv.lock`, `go.mod`, `Cargo.toml` / `Cargo.lock`.
- Acusa **manifesto sem lockfile** (build não reproduzível → teto em `supply-chain`), versões abertas (`*`, `latest`, git sem commit, URL `http://`), e **scripts de instalação** (`preinstall`/`install`/`postinstall`) que executam código no `npm install`.
- Gera `out/audit-deps.json`.

### Consolidar os 3 relatórios no `audit.mjs`

```bash
node "${CLAUDE_SKILL_DIR}/scripts/audit.mjs" --arch out/audit-arch.json --deps out/audit-deps.json
```

Isso consolida todos os **tetos automáticos** em `out/audit.json` antes de chamar o avaliador.

## 3. Loop da auditoria

1. Rodar `arch.mjs` e `deps.mjs`, depois `audit.mjs --arch out/audit-arch.json --deps out/audit-deps.json`.
   Falhas automáticas aplicam **teto ≤ 6** sem exceção:

   | Falha automática | Critério limitado a 6 |
   |---|---|
   | Segredo no código ou arquivo sensível fora do `.gitignore` | `seguranca`, `higiene-repo` |
   | Vulnerabilidade alta/crítica no audit de dependências | `seguranca`, `supply-chain` |
   | Manifesto de dependências sem lockfile | `supply-chain` |
   | Teste falhou, estourou o tempo ou nenhum teste configurado | `confiabilidade`, `cobertura-verificacao` |
   | Erro de tipo ou lint falhou | `manutencao`, `confiabilidade` |
   | Marcador de conflito de merge | `confiabilidade`, `manutencao` |
   | Ciclos de dependência ou > 2 arquivos gigantes (> 1000 linhas) sem justificativa | `arquitetura` |
   | Links internos quebrados na documentação ou sobra de debug em código de servidor | `higiene-repo` / `observabilidade` |

2. Ler `out/audit.json`, `out/audit-arch.json` e `out/audit-deps.json`.
3. Verificar **cada suspeita** usando `references/checklist.md` (método `fp-check`: origem da entrada → validação/framework → contexto de execução → veredito `VERDADEIRO POSITIVO` / `PRECISA VERIFICAR` / `FALSO POSITIVO`).
4. Dar nota de 1 a 10 usando as âncoras de `references/rubrica.md`, respeitando os tetos do passo 1:
   - **Modo completo:** chamar o avaliador independente (`references/avaliador.md`). Nota final = menor valor entre avaliador e teto. Divergência de 2+ pontos: vale a do avaliador.
   - **Modo rápido:** você mesmo dá a nota, com a rubrica aberta.

   Critérios (8):
   - `seguranca` (segredos, injeção, controle de acesso, sharp edges, infra/CI)
   - `supply-chain` (lockfiles, pinagem, scripts de install, vulnerabilidades)
   - `arquitetura` (acoplamento, ciclos, profundidade dos módulos, duplicação, hotspots)
   - `confiabilidade` (erros tratados, timeouts, testes, tipos)
   - `manutencao` (legibilidade, lint, arquivos/funções contidos, consistência)
   - `observabilidade` (logs com contexto, sem segredo no log, saúde/métricas)
   - `higiene-repo` (`.gitignore`, docs fiéis ao código, links válidos, sem lixo versionado)
   - `cobertura-verificacao` (testes, tipos, lint, CI, sem lacunas ocultas)

5. Se estiver em **modo diagnóstico (somente leitura)**, entregar agora com a tabela de notas, achados verificados (`P0`–`P3`), falsos positivos descartados, mapa de hotspots/arquitetura e o que ficou fora da cobertura.
6. Se estiver em **modo correção**, corrigir na ordem: tetos automáticos → `P0`/`P1` confirmados → `P2` e arquitetura/hotspots. Repetir até todas as notas serem **8+** (máx. 4 rodadas) e entregar com **antes/depois das notas**, tabela final e resumo do que mudou por rodada.

## 4. Regras gerais

- **Saída limpa e objetiva:** os scripts resumem no terminal e guardam detalhes em `out/`. Na entrega, mostre tabela de notas, achados com `arquivo:linha`, falsos positivos descartados e o bloco `Não coberto`.
- **Nunca inventar cobertura:** se `audit` ou `testes` deu `nao-configurado` ou `nao-verificado`, reporte exatamente isso.
- **`out/` fora do git:** certifique-se de que `out/` esteja no `.gitignore` antes de recomendar commit.
- **Documentação viva:** se a auditoria corrigir arquitetura, segurança ou comandos do projeto, atualizar `CLAUDE.md` / `README.md` / `AGENTS.md`.
