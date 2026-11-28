<p align="center">
  <img src="assets/banner.png" alt="Banca-selo — selo de entrega 8+ para Design, Backend e Auditoria Universal" width="100%">
</p>

Três skills para **Claude Code** e **Antigravity** que formam um ecossistema completo de qualidade: o trabalho só recebe o selo de entrega quando todas as notas chegam a **8+**.

| Skill | Para quê | Comando |
|---|---|---|
| `banca-selo-design` | Interface: site, app web, app mobile, programa desktop | `/banca-selo-design` |
| `banca-selo-backend` | Backend: API, serviço, worker, script, CLI, migração | `/banca-selo-backend` |
| `banca-selo-auditoria` | Auditoria universal de qualquer repositório, stack ou linguagem | `/banca-selo-auditoria` |

## Como funciona na prática

<p align="center">
  <img src="assets/demo-banca-selo.gif" alt="Demonstração das três skills rodando testes automáticos, mutação, bench, auditoria e entrega 8+" width="100%">
</p>

<p align="center">
  <img src="assets/fluxo.png" alt="Fluxo em 4 etapas do ecossistema Banca-Selo" width="100%">
</p>

As três seguem o mesmo método:

- **Checagens automáticas que limitam a nota:** falha automática trava o critério em **≤ 6** (sem exceção).
- **Ausência de dado nunca é laudo limpo:** o que não foi medido sai explícito em `Não coberto` / `nao-configurado`.
- **Rubrica com âncoras 4/6/8/10:** para a nota não ser chute.
- **Avaliador independente:** um subagente separado que não viu a conversa (`Agent` no Claude Code, `invoke_subagent` no Antigravity).
- **Modo rápido vs. completo:** rápido para ajustes pontuais (1 rodada); completo para trabalho novo ou auditoria inteira (até 4 rodadas com relatório de parada).

> Antes as duas primeiras se chamavam `contrato-de-estilo` e `contrato-de-backend`. O link antigo do repositório redireciona para este.

## Instalar

### Claude Code

Windows (PowerShell):

```powershell
git clone https://github.com/mbello1998/banca-selo
Copy-Item -Recurse banca-selo\skills\* $HOME\.claude\skills\
```

macOS / Linux:

```bash
git clone https://github.com/mbello1998/banca-selo
cp -r banca-selo/skills/* ~/.claude/skills/
```

Reinicie o Claude Code. Só precisa de Node 18+. Não tem `npm install`.

### Antigravity

As três skills também estão empacotadas no repositório [antigravity-skills](https://github.com/mbello1998/antigravity-skills) (plugin `claude-skills`), com suporte nativo a `invoke_subagent` e regra `always_on` para `banca-selo-design`.

## banca-selo-design

Critérios avaliados: `hierarquia`, `legibilidade-celular`, `consistência`, `espaçamento`, `estados`, `acessibilidade`, `fidelidade à marca` e `qualidade do movimento`.

- **`scripts/check.mjs`** faz as checagens automáticas (360 / 1440 px + reflow 320 px): axe-core (WCAG 2.2 AA), alvos < 44 px, rolagem horizontal e reflow 320 px, texto cortado ou vazando, tipografia do texto corrido, foco via Tab, contraste no modo escuro e cor solta fora dos tokens.
- **`scripts/shoot.mjs`** captura 360/768/1440 px, estados (`--click` / `--estado`), modo escuro e miniatura borrada (`out/<label>/squint/`). O `--compare` monta lado a lado na mesma escala com `*.diff.png` e `diff.json`.
- **`playwright-core` e `axe-core`** vêm inclusos em `node_modules/` (13 MB).

```bash
node ~/.claude/skills/banca-selo-design/scripts/check.mjs --url http://localhost:4321 --pages /,/contato --src src
node ~/.claude/skills/banca-selo-design/scripts/shoot.mjs --url http://localhost:4321 --pages /,/contato --label before
node ~/.claude/skills/banca-selo-design/scripts/shoot.mjs --url http://localhost:4321 --pages /,/contato --label after
node ~/.claude/skills/banca-selo-design/scripts/shoot.mjs --compare out/before out/after
```

## banca-selo-backend

Critérios avaliados: `correção`, `contrato`, `tratamento de erros`, `segurança`, `dados`, `observabilidade`, `desempenho`, `conectividade-recursos`, `saída no console` e `manutenção`.

Os critérios `desempenho`, `conectividade-recursos` e `console` são **medidos**, não estimados. Zero dependências externas (Node 18+).

- **`scripts/check.mjs`** detecta Node, Python, Go e Rust, roda testes/tipos/lint/audit em paralelo (com cache por impressão digital), varre só o diff (`segredos`, `debug`, `conflitos`, suspeitas OWASP) e consolida `--probe`, `--bench` e `--mutacao`.
- **`scripts/probe.mjs`** compara rotas antes/depois e detecta `casing-misto` e `erro-com-status-200`.
- **`scripts/bench.mjs`** mede p95/p99, vazão, keep-alive, compressão, CPU/memória/threads/handles e ruído/traces/segredos no log (`--log`).
- **`scripts/mutate.mjs`** aplica mutação no diff e mede quantas regressões os testes pegam (`< 50%` trava `correção` em ≤ 6).

```bash
node ~/.claude/skills/banca-selo-backend/scripts/check.mjs
node ~/.claude/skills/banca-selo-backend/scripts/probe.mjs --url http://localhost:3000 --routes "GET /health,GET /api/itens" --label before
node ~/.claude/skills/banca-selo-backend/scripts/bench.mjs --url http://localhost:3000 --routes "GET /health" --label after --log out/server.log
node ~/.claude/skills/banca-selo-backend/scripts/mutate.mjs --max 8
node ~/.claude/skills/banca-selo-backend/scripts/check.mjs --probe out/probe/compare.json --bench out/bench/after.json --mutacao out/mutacao.json
```

## banca-selo-auditoria

<p align="center">
  <img src="assets/auditoria-arquitetura.png" alt="Visão geral da banca-selo-auditoria: Segurança, Arquitetura e Supply Chain" width="100%">
</p>

Auditoria universal para qualquer repositório, stack ou linguagem (Node/TS, Python, Go, Rust, Java, C#, PHP, Ruby, Swift, Docker, GitHub Actions, Terraform, monorepos). Zero dependências externas (Node 18+).

Critérios avaliados (8): `seguranca`, `supply-chain`, `arquitetura`, `confiabilidade`, `manutencao`, `observabilidade`, `higiene-repo` e `cobertura-verificacao`.

- **Escala adaptativa (`SMALL < 20` / `MEDIUM 20–200` / `LARGE 200+`):** ajusta a profundidade ao tamanho do repo e diferencia **modo diagnóstico** (somente leitura) de **modo correção** (loop até 8+).
- **`scripts/audit.mjs`** detecta stacks e executa verificadores nativos em paralelo, checa segredos e arquivos sensíveis fora do `.gitignore`, sharp edges (`timeout=0`, TLS off, cripto fraca, `catch` vazio), Dockerfiles (`root`, `:latest`, `curl | sh`), GitHub Actions (`pull_request_target`, script injection, `@main`), configs de agentes/MCP e links quebrados na documentação. Aceita `--diff <ref>` para auditar apenas PRs/mudanças.
- **`scripts/arch.mjs`** constrói o grafo de imports, detecta **ciclos**, calcula **fan-in / fan-out**, **arquivos órfãos**, **duplicação** (blocos de 5 linhas), **deriva de casing** (`camelCase` vs `snake_case`) e **hotspots** no git (`churn × tamanho × fixes`), exportando `out/audit-arch.json` e `out/audit-arch.mmd` (Mermaid).
- **`scripts/deps.mjs`** audita manifestos e lockfiles (`package-lock`, `pnpm-lock`, `yarn.lock`, `uv.lock`, `poetry.lock`, `go.sum`, `Cargo.lock`), versões soltas (`*`, `latest`, `http://`) e scripts de instalação (`preinstall`/`install`/`postinstall`).
- **Filtro anti-falso-positivo (`references/checklist.md`):** toda suspeita passa por verificação `source → sink` antes de virar achado (`VERDADEIRO POSITIVO`, `PRECISA VERIFICAR` ou `FALSO POSITIVO` descartado).

```bash
node ~/.claude/skills/banca-selo-auditoria/scripts/arch.mjs
node ~/.claude/skills/banca-selo-auditoria/scripts/deps.mjs
node ~/.claude/skills/banca-selo-auditoria/scripts/audit.mjs --arch out/audit-arch.json --deps out/audit-deps.json
```

## Deixar como padrão de entrega

Adicione ao `~/.claude/CLAUDE.md` (no Antigravity, a regra de design já vem ativa no plugin `claude-skills`):

```markdown
## Banca-selo (padrão de entrega)

- Ao terminar qualquer tarefa que altere interface (tela, página, componente, estilo) em qualquer projeto, aplicar a skill `banca-selo-design` antes de declarar pronto.
- Rodar o loop de notas nas telas afetadas. Só entregar com todas as notas 8+, junto da tabela de notas e do antes/depois.
- Tarefas de backend: aplicar `banca-selo-backend` quando pedido.
- Auditorias gerais de repositório/segurança/arquitetura: aplicar `banca-selo-auditoria` quando pedido.
```

## Licenças

Skills: MIT. Dependências inclusas na `banca-selo-design`: `playwright-core` (Apache-2.0) e `axe-core` (MPL-2.0), com as licenças originais em `node_modules/`.

## Créditos

SKL Developers.
