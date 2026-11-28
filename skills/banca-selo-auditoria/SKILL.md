---
name: banca-selo-auditoria
description: Use quando o usuário pedir para auditar um repositório ou base de código de qualquer linguagem ("audita o projeto", "auditoria completa", "auditoria de código", "auditoria de segurança", "revisa a arquitetura", "health check do repo", "acha os problemas", "passa na banca de auditoria", "audita e corrige") ou invocar /banca-selo-auditoria; também antes de entregar uma release, ao receber um repositório de terceiros para avaliar, ou quando suspeitar de segredo vazado, dependência insegura ou acoplamento ruim. Irmã de banca-selo-design (telas) e banca-selo-backend (APIs em execução).
---

# Banca-selo · auditoria

Irmã universal de `banca-selo-design` e `banca-selo-backend`, feita para auditar **qualquer base de código** (web, backend, mobile, CLI, biblioteca, infra/CI, monorepo, multi-linguagem) de ponta a ponta.

> **Repositório de terceiros ou que você não confia?** Rode com `--sem-executar`. Sem ele, `audit.mjs` roda os testes, tipos e lint **do próprio projeto** (`npm test` executa o que o `package.json` mandar). O que não rodou sai como `nao-verificado`, nunca como limpo.

O objetivo é separar **fato medido** de opinião, eliminar falsos positivos antes de acusar e só dar o selo quando todos os critérios chegam a **8+** (ou entregar o diagnóstico completo com o que trava cada nota).

## 0. Regra de ouro e posturas

1. **Ausência de dado nunca é laudo limpo.** Todo item sai como `passou`, `falhou`, `nao-configurado` ou `nao-verificado` (regra `supply-chain-risk-auditor`). Se não há testes ou lockfile, isso aparece explicitamente na cobertura e limita a nota.
2. **Rastreie antes de acusar (`fp-check`).** Padrão de texto (`suspeitas`) não é vulnerabilidade: confirme origem da entrada, proteção do framework e chamadores antes de reportar como problema real.
3. **Respeite o pedido — diagnóstico x correção:**
   - **Somente leitura ("audita", "faz um diagnóstico", "onde estão os problemas"):** NÃO edite código do projeto. Rode os scripts, chame o avaliador, verifique os achados e entregue o **Relatório da Banca** com notas, evidências e plano de ação priorizado.
   - **Correção ("audita e corrige", "passa na banca até 8+"):** rode o loop de correção até todas as notas chegarem a **8+** (máximo 4 rodadas).

### 0.1 Triagem rápida na chamada direta (antes do fluxo completo)

Quando o usuário chamar `/banca-selo-auditoria` diretamente num projeto:
1. Rode primeiro o olhar rápido sem executar testes nem `npm audit` de rede: `node "${CLAUDE_SKILL_DIR}/../banca-selo/scripts/triagem.mjs" --pilar auditoria --out out/triagem.json --historico` (ou `audit.mjs --rapido`).
2. Mostre os pontos ruins, a grade conservadora (`estimativa atual` vs `alvo realista`, sem prometer `10`) e o caminho de `out/historico/GUIA.md`.
3. Peça o aceite do usuário antes de rodar a auditoria pesada (`arch.mjs` + suíte completa) ou editar arquivos. Ao final de cada rodada normal, salve o comparativo com `historico.mjs`.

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

- Roda o que o projeto já tem configurado, na raiz **e em cada subprojeto** (monorepo, até 3 níveis; workspace npm/Cargo/Gradle/Maven/.sln na raiz cobre os filhos). Nunca instala nada; cache de 24 h por impressão digital do código e por lockfile.

  | Stack | testes | tipos | lint | audit |
  |---|---|---|---|---|
  | Node/TS | script `test` | `typecheck` / `tsc --noEmit` | script `lint` | `npm audit` |
  | Python | pytest | mypy / pyright | ruff / flake8 | pip-audit |
  | Go | `go test` | `go vet` | golangci-lint | govulncheck |
  | Rust | `cargo test` | `cargo check` | clippy | cargo-audit |
  | Java/Kotlin | `mvn`/`mvnw`/`gradle`/`gradlew` test | (no build) | — | — |
  | .NET | `dotnet test` | — | — | `dotnet list package --vulnerable` |
  | PHP | `composer test` / phpunit | phpstan | — | `composer audit` |
  | Ruby | rspec / `rake test` | — | rubocop | bundle-audit |
  | Swift / C++ | `swift test` / `ctest` | — | — | — |

  Stack reconhecida sem a ferramenta instalada sai como `nao-verificado` com o motivo (ex.: `mvn/mvnw nao encontrado`), nunca como "sem teste".
- **Segredos** (só padrões de alta precisão; o valor nunca é impresso): código, `.json`, `.md`, `.yaml`, `.env.example`, `.tfvars`... e as **últimas 200 versões do git** (`--historico N`). Segredo apagado do arquivo continua no histórico e precisa ser **revogado**. Arquivo ignorado pelo git e pasta vendorizada (`node_modules`, `vendor`, `dist`) ficam de fora.
- **Arquivos sensíveis** fora do `.gitignore` (`.env`, `*.env`, `*.pem`, `id_rsa`, `token.json`, `credentials*.json`, `settings.local.json`, `terraform.tfstate`), marcadores de conflito de merge e sobras de debug.
- **Suspeitas** (não limitam nota antes do `fp-check`): SQL montado (só com forma real de SQL: `SELECT…FROM`, `INSERT INTO`, `UPDATE x SET`, `DELETE FROM`), comando montado, desserialização insegura, XSS cru, path traversal, segredo no log, JWT sem verificar, `Math.random`/`random` para token, **sharp edges** (TLS desligado, `timeout=0`, CORS `*`, `catch` vazio, cripto fraca, `@ts-ignore`), **Docker** (sem `USER`, sem tag fixa, `curl | sh`, segredo em `ENV/ARG`), **GitHub Actions** (`pull_request_target` + checkout, `github.event.*` interpolado, action em `@main`, sem `permissions:`), **agentes/MCP** (`bypassPermissions`, allowlist `*`) e **links quebrados em qualquer `.md`** (inclusive `SKILL.md` e `references/`).
- Marca `[entrada do usuario na linha]` quando há input externo direto na linha e aplica `banca:ok` para falsos positivos justificados.
- Saída: resumo no console + `out/audit.json`.

### Arquitetura e acoplamento (`arch.mjs`)

```bash
node "${CLAUDE_SKILL_DIR}/scripts/arch.mjs"                   # mapa completo + out/audit-arch.json + .mmd
node "${CLAUDE_SKILL_DIR}/scripts/arch.mjs" --src src         # escopo em pasta(s)
```

- Constrói o grafo de imports sem dependências externas: JS/TS/Astro/Vue/Svelte (relativos), Python, Go (pelo `module` do `go.mod`), Rust (`mod x;` e `use crate::`), Java/Kotlin (`import com.x.Y`), PHP (`require`/`include` e `use` com PSR-4 do `composer.json`) e Ruby (`require_relative`). Linguagem presente sem resolvedor (C#, Swift, Dart, C/C++...) sai em `grafoNaoCoberto` e vira `nao-verificado`: ciclo nunca é dado como "zero" sem ter sido medido.
- Calcula **ciclos de dependência**, **fan-in** (raio de explosão: arquivos mais importados), **fan-out** (módulos sobrecarregados), **arquivos órfãos** (sem quem importe, fora pontos de entrada, rotas, testes, scripts com shebang e pastas `bin/`, `scripts/`, `tools/`), **duplicação entre arquivos** (janelas normalizadas de 5 linhas; trecho entre `===== BLOCO COMUM` e `===== FIM DO BLOCO COMUM` é cópia sincronizada e testada e fica fora), **deriva de casing** (`camelCase` vs `snake_case`) e **hotspots de risco** no git (`churn × tamanho × commits de fix/sec`).
- Gera `out/audit-arch.json` e `out/audit-arch.mmd` (diagrama Mermaid pronto para abrir ou embutir no relatório).

### Cadeia de suprimentos e dependências (`deps.mjs`)

```bash
node "${CLAUDE_SKILL_DIR}/scripts/deps.mjs"                   # manifestos, lockfiles e scripts de install
```

- Lê, na raiz e em subprojetos: Node (`package.json` + `package-lock`/`pnpm-lock`/`yarn.lock`/`bun.lock`), Python (`requirements*.txt`, `pyproject.toml`, `Pipfile`, `uv.lock`/`poetry.lock`), Go (`go.sum`), Rust (`Cargo.lock`), PHP (`composer.lock`), Ruby (`Gemfile.lock`), Swift (`Package.resolved`) e JVM (Maven/Gradle). Lockfile do workspace na raiz cobre os filhos.
- Acusa **manifesto sem lockfile** (build não reproduzível → teto em `supply-chain`; `requirements.txt` só vale como lockfile com `==` em toda linha), versões abertas (`*`, `latest`, `+`, git sem commit/rev/tag, `http://`, inclusive no `package-lock.json`) e **scripts de instalação** (npm `preinstall`/`install`/`postinstall`/`prepare`, `hasInstallScript` no lockfile, composer `post-install-cmd`).
- Maven e Gradle sem `gradle.lockfile` saem como `nao-verificado` (transitivas não travadas), nunca como limpo.
- Gera `out/audit-deps.json`.

### Consolidar os 3 relatórios no `audit.mjs`

```bash
node "${CLAUDE_SKILL_DIR}/scripts/audit.mjs" --arch out/audit-arch.json --deps out/audit-deps.json
```

Isso consolida todos os **tetos automáticos** em `out/audit.json` antes de chamar o avaliador.

## 3. Loop da auditoria

1. Rodar `arch.mjs` e `deps.mjs`, depois `audit.mjs --arch out/audit-arch.json --deps out/audit-deps.json`.
   Falhas automáticas aplicam **teto** sem exceção: 6, ou 4 para segredo exposto (âncora 4 da rubrica).

   | Falha automática | Critério limitado |
   |---|---|
   | Segredo no código, config ou docs, ou no histórico recente do git | `seguranca` ≤ 4 |
   | Arquivo sensível fora do `.gitignore` | `seguranca` ≤ 4, `higiene-repo` ≤ 6 |
   | Vulnerabilidade alta/crítica no audit de dependências | `seguranca`, `supply-chain` |
   | Manifesto de dependências sem lockfile | `supply-chain` |
   | Teste falhou, estourou o tempo, nenhum teste configurado, teste existe mas falta a ferramenta, ou `--sem-executar` | `confiabilidade`, `cobertura-verificacao` |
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
- **Falso positivo justificado:** comentário `banca:ok <motivo>` na linha. Use pouco e sempre com motivo; o avaliador lê o motivo.
- **Opções:** `--sem-executar`, `--skip testes,tipos,lint,audit,varredura,historico`, `--historico <n commits>`, `--timeout <s>`, `--jobs <n>`, `--no-cache`, `--out <arquivo>`.
- **A própria skill é testada:** `npm test` e `npm run lint` nesta pasta (zero dependências).
- **Documentação viva:** se a auditoria corrigir arquitetura, segurança ou comandos do projeto, atualizar `CLAUDE.md` / `README.md` / `AGENTS.md`.
