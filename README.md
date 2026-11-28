<p align="center">
  <img src="assets/banner.png" alt="Banca-selo — selo de entrega 8+ para Design, Backend e Auditoria Universal" width="100%">
</p>

Quatro skills para **Claude Code** e **Antigravity** que formam um ecossistema completo de qualidade: o trabalho só recebe o selo de entrega quando todas as notas chegam a **8+**.

| Skill | Para quê | Comando |
|---|---|---|
| `banca-selo` | Entrada única: detecta front/back/fullstack, faz triagem rápida, gera grade conservadora e salva histórico/backup em `out/historico/` | `/banca-selo` |
| `banca-selo-design` | Interface: site, app web, app mobile, programa desktop | `/banca-selo-design` |
| `banca-selo-backend` | Backend: API, serviço, worker, script, CLI, migração | `/banca-selo-backend` |
| `banca-selo-auditoria` | Auditoria universal de qualquer repositório, stack ou linguagem | `/banca-selo-auditoria` |

## Como funciona na prática

<p align="center">
  <img src="assets/demo-banca-selo.gif" alt="Demonstração em 4 atos: Design, Backend, Auditoria Universal e Linha do Tempo conjunta" width="100%">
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

<!-- linha-do-tempo:inicio (gerado por tools/linha-do-tempo.mjs; nao edite a mao) -->
## Linha do tempo do projeto

<p align="center">
  <picture>
    <source media="(max-width: 640px)" srcset="assets/linha-do-tempo-mobile.svg">
    <img src="assets/linha-do-tempo.svg" alt="Linha do tempo da banca-selo: 6 h 55 min de trabalho ativo e 1,4 mi de tokens gerados" width="100%">
  </picture>
</p>

**Ordem dos dados:** os números seguem a sequência cronológica de criação (de `27/11 16:40` até `28/11 14:36`), do gráfico geral para o detalhamento por etapa na tabela abaixo:
1. **Data e Hora** — janela de início de cada marco em horário de Brasília (UTC−3).
2. **Etapa e Skill** — o que foi construído/corrigido e qual pilar atuou (`design`, `backend`, `auditoria` ou `as 4 skills`).
3. **Tempo ativo** — soma dos intervalos `< 15 min` entre eventos das sessões principais (pausas longas ficam fora; subagentes paralelos não somam tempo duplicado).
4. **Tokens gerados** — tokens de saída (`output_tokens`) produzidos no Claude Code e no Antigravity (incluindo subagentes).
5. **Tokens processados** — entrada nova + gravação e leitura de cache reenviadas a cada resposta do modelo.

| Data | Hora | Etapa | Skill | Tempo ativo | Tokens gerados | Tokens processados |
|---|---|---|---|---:|---:|---:|
| 27/11 | 16:40 | **Nasce o contrato-de-estilo**: Padrão de design para qualquer interface; publicado no GitHub como regra padrão de entrega | design | 18 min | 20.382 | 3.101.710 |
| 27/11 | 17:45 | **check.mjs e shoot.mjs**: axe-core, alvos de toque, rolagem, foco e cor solta; capturas antes/depois em 360/768/1440 px | design | 8 min | 32.315 | 2.600.399 |
| 27/11 | 17:55 | **Rubrica e avaliador separado**: Âncoras 4/6/8/10, avaliador que só vê as imagens, limite de 4 rodadas, dependências vendorizadas | design | 32 min | 121.085 | 36.155.934 |
| 27/11 | 21:55 | **Nasce a banca-selo-backend**: Renomeia tudo para banca-selo; check em paralelo com cache, probe de contrato, bench medido, avaliador P0–P3 | backend | 90 min | 310.624 | 75.756.591 |
| 28/11 | 00:57 | **Mutação, velocidade e nomes**: mutate.mjs com diário, check 15 s → 0,6 s, bench 40 s → 13 s; design ganha reflow, tipografia e modo escuro | backend | 33 min | 122.820 | 47.693.906 |
| 28/11 | 02:20 | **Nasce a banca-selo-auditoria**: Auditoria universal (Antigravity): segredos, sharp edges, supply chain, grafo de arquitetura e fp-check | auditoria | 10 min | 62.567 | 8.774.838 |
| 28/11 | 09:50 | **Rodada 1: diagnóstico**: A própria auditoria roda nas 3 skills: 10 achados, 2 P1 | as 4 skills | 6 min | 19.862 | 3.402.218 |
| 28/11 | 10:02 | **Rodada 2: correção**: 10 stacks + monorepo, segredos no git, OWASP API, Web Vitals, lockfile, CI, 34 testes | as 4 skills | 42 min | 201.490 | 42.392.715 |
| 28/11 | 10:45 | **Avaliador independente**: Notas de 4 a 9; acha P0 (execução de código com --sem-executar) | as 4 skills | 11 min | 38.057 | 8.572.576 |
| 28/11 | 10:57 | **Rodada 3: correção do P0**: Sonda Python isolada, fsmonitor, scripts/comum, 51 testes, Prettier | as 4 skills | 13 min | 66.921 | 33.438.171 |
| 28/11 | 11:11 | **Instalação e reavaliação**: Instalado no Claude e no Antigravity; segundo avaliador independente | as 4 skills | 14 min | 70.319 | 32.701.133 |
| 28/11 | 11:26 | **Publicação, visual e GIFs**: PR #1 merged, CI verde (Linux/Win), artes, GIF 4 atos com auditoria, logo SKL Kubernetes e linha do tempo | as 4 skills | 76 min | 217.306 | 32.989.272 |
| 28/11 | 12:45 | **Entrada única, triagem e auditoria 8+**: Nasce /banca-selo, triagem --rapido, out/historico/ + backup, 5 bugs corrigidos, avaliador 8+ e guia Antigravity | as 4 skills | 62 min | 83.898 | 20.241.764 |
| **Total** | | 27/11 16:40 → 28/11 14:36 | | **6 h 55 min** | **1.367.646** | **347.821.227** |

Medido nos transcripts do Claude Code e do Antigravity (3 Claude + 2 Antigravity). Detalhamento narrativo em [Linha do tempo](#linha-do-tempo) e changelog por skill em [CHANGELOG.md](CHANGELOG.md).
<!-- linha-do-tempo:fim -->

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

Windows (PowerShell):

```powershell
git clone https://github.com/mbello1998/banca-selo
Copy-Item -Recurse banca-selo\skills\* $HOME\.agents\skills\
```

macOS / Linux:

```bash
git clone https://github.com/mbello1998/banca-selo
cp -r banca-selo/skills/* ~/.agents/skills/
```

Reinicie o Antigravity (ou recarregue a janela). Só precisa de Node 18+.

> **Usa o plugin `claude-skills`?** As quatro skills também estão empacotadas em [antigravity-skills](https://github.com/mbello1998/antigravity-skills) (plugin `claude-skills`), com suporte nativo a `invoke_subagent` e regra `always_on` para `banca-selo-design` — para atualizar só as skills do plugin, copie para `$HOME\.gemini\config\plugins\claude-skills\skills\` (Windows) ou `~/.gemini/config/plugins/claude-skills/skills/` (macOS/Linux).

## banca-selo-design

Critérios avaliados: `hierarquia`, `legibilidade-celular`, `consistência`, `espaçamento`, `estados`, `acessibilidade`, `fidelidade à marca`, `desempenho` e `qualidade do movimento`.

- **`scripts/check.mjs`** faz as checagens automáticas (360 / 1440 px + reflow 320 px): axe-core (WCAG 2.2 AA), alvos < 44 px, rolagem horizontal e reflow 320 px, texto cortado ou vazando, tipografia do texto corrido, foco via Tab, contraste no modo escuro, cor solta fora dos tokens e **desempenho no celular** (CPU 4x, 4G lenta: LCP, CLS, TBT, FCP, TTFB pelos limites do web.dev, mais CSS/JS bloqueando a pintura, imagem sem dimensão ou pesada, texto sem compressão e estático sem cache).
- **`scripts/shoot.mjs`** captura 360/768/1440 px, estados (`--click` / `--estado`), modo escuro e miniatura borrada (`out/<label>/squint/`). O `--compare` monta lado a lado na mesma escala com `*.diff.png` e `diff.json`.
- **`playwright-core` e `axe-core`** vêm inclusos em `node_modules/` (13 MB), travados pelo `package-lock.json` (sha512). O CI confere arquivo a arquivo que o vendorizado é igual ao tarball oficial do npm.

```bash
node ~/.claude/skills/banca-selo-design/scripts/check.mjs --url http://localhost:4321 --pages /,/contato --src src
node ~/.claude/skills/banca-selo-design/scripts/shoot.mjs --url http://localhost:4321 --pages /,/contato --label before
node ~/.claude/skills/banca-selo-design/scripts/shoot.mjs --url http://localhost:4321 --pages /,/contato --label after
node ~/.claude/skills/banca-selo-design/scripts/shoot.mjs --compare out/before out/after
```

## banca-selo-backend

Critérios avaliados: `correção`, `contrato`, `tratamento de erros`, `segurança`, `dados`, `observabilidade`, `desempenho`, `conectividade-recursos`, `saída no console` e `manutenção`.

Os critérios `desempenho`, `conectividade-recursos` e `console` são **medidos**, não estimados. Zero dependências externas (Node 18+).

- **`scripts/check.mjs`** detecta Node, Python, Go, Rust, Java/Kotlin, .NET, PHP, Ruby, Swift e C/C++ (inclusive subprojetos de monorepo tocados pelo diff), roda testes/tipos/lint/audit em paralelo (com cache por impressão digital), varre só o diff (`segredos` também em `.json`/`.md`/`.yaml`, `debug`, `conflitos`, suspeitas OWASP) e consolida `--probe`, `--bench` e `--mutacao`. `--sem-executar` para repositório de terceiros.
- **`scripts/probe.mjs`** compara rotas antes/depois (`casing-misto`, `erro-com-status-200`) e roda sondas do **OWASP API Top 10**: rota que responde sem autenticação (`--header`), BOLA/IDOR com o token de outro usuário (`--header-b`), stack trace na resposta, cabeçalho que revela tecnologia e rota inexistente sem 404.
- **`scripts/bench.mjs`** mede p95/p99, vazão, keep-alive, compressão, CPU/memória/threads/handles e ruído/traces/segredos no log (`--log`).
- **`scripts/mutate.mjs`** aplica mutação no diff e mede quantas regressões os testes pegam (`< 50%` trava `correção` em ≤ 6). O diário de recuperação nunca sobrescreve edição feita depois de uma queda.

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

Auditoria universal para qualquer repositório, stack ou linguagem (Node/TS, Python, Go, Rust, Java/Kotlin, .NET, PHP, Ruby, Swift, C/C++, Docker, GitHub Actions, Terraform, monorepos). Zero dependências externas (Node 18+). Em repositório de terceiros, use `--sem-executar`: sem ele, os testes do próprio projeto rodam.

Critérios avaliados (8): `seguranca`, `supply-chain`, `arquitetura`, `confiabilidade`, `manutencao`, `observabilidade`, `higiene-repo` e `cobertura-verificacao`.

- **Escala adaptativa (`SMALL < 20` / `MEDIUM 20–200` / `LARGE 200+`):** ajusta a profundidade ao tamanho do repo e diferencia **modo diagnóstico** (somente leitura) de **modo correção** (loop até 8+).
- **`scripts/audit.mjs`** detecta stacks e executa verificadores nativos em paralelo, checa segredos e arquivos sensíveis fora do `.gitignore`, sharp edges (`timeout=0`, TLS off, cripto fraca, `catch` vazio), Dockerfiles (`root`, `:latest`, `curl | sh`), GitHub Actions (`pull_request_target`, script injection, `@main`), configs de agentes/MCP, links quebrados em qualquer `.md`, segredos também em `.json`/`.md`/`.yaml` e nas **últimas 200 versões do git** (segredo apagado continua no histórico). Aceita `--diff <ref>` para auditar apenas PRs/mudanças.
- **`scripts/arch.mjs`** constrói o grafo de imports (JS/TS, Python, Go, Rust, Java/Kotlin, PHP com PSR-4, Ruby; linguagem sem resolvedor vira `nao-verificado`, nunca "zero ciclos"), detecta **ciclos**, calcula **fan-in / fan-out**, **arquivos órfãos**, **duplicação** (blocos de 5 linhas), **deriva de casing** (`camelCase` vs `snake_case`) e **hotspots** no git (`churn × tamanho × fixes`), exportando `out/audit-arch.json` e `out/audit-arch.mmd` (Mermaid).
- **`scripts/deps.mjs`** audita manifestos e lockfiles na raiz e em subprojetos (`package-lock`, `pnpm-lock`, `yarn.lock`, `uv.lock`, `poetry.lock`, `go.sum`, `Cargo.lock`, `composer.lock`, `Gemfile.lock`, `Package.resolved`; Maven/Gradle sem lock = `nao-verificado`), versões soltas (`*`, `latest`, `+`, git sem commit, `http://`) e scripts de instalação (npm e composer).
- **Filtro anti-falso-positivo (`references/checklist.md`):** toda suspeita passa por verificação `source → sink` antes de virar achado (`VERDADEIRO POSITIVO`, `PRECISA VERIFICAR` ou `FALSO POSITIVO` descartado).

```bash
node ~/.claude/skills/banca-selo-auditoria/scripts/arch.mjs
node ~/.claude/skills/banca-selo-auditoria/scripts/deps.mjs
node ~/.claude/skills/banca-selo-auditoria/scripts/audit.mjs --arch out/audit-arch.json --deps out/audit-deps.json
```

## Desenvolvimento

Cada skill se testa sozinha, sem dependências além do Node (a design abre um Chromium/Chrome/Edge de verdade):

```bash
cd skills/banca-selo-auditoria && npm test && npm run lint   # 22 testes: cada detector com caso que pega e caso que não
cd skills/banca-selo-backend   && npm test && npm run lint   # servidor HTTP real: contrato, OWASP API, bench, mutação
cd skills/banca-selo-design    && npm test && npm run lint   # página boa sem teto, página ruim com teto, Web Vitals, shoot/compare
```

- **Código compartilhado:** o `BLOCO COMUM` de `scripts/_lib.mjs` (auditoria e backend) e `tests/lint.mjs`/`tests/_helpers.mjs` (as 3) têm uma origem só, a `banca-selo-auditoria`. Edite lá e rode `node tools/sync-comum.mjs`; `--check` falha se algo divergir.
- **Dependências vendorizadas da design:** `node tools/verificar-vendor.mjs` baixa os tarballs do npm, confere o sha512 do lockfile e compara arquivo a arquivo com `node_modules/`.
- **CI** (`.github/workflows/ci.yml`): Linux e Windows, Node 20/22/24, as mesmas checagens acima, `verificar-vendor`, `npm audit` e a própria `banca-selo-auditoria` auditando este repositório. Roda em todo push, PR e toda segunda (vulnerabilidade nova sem precisar de commit). Dependabot abre PR para o npm da design e para as Actions (fixadas por SHA).
- **Linha do tempo viva (regra padrão):** qualquer alteração no repositório deve ir acompanhada da atualização da linha do tempo (`docs/marcos.json`, `tools/medir-uso.mjs`, `tools/linha-do-tempo.mjs`, `CHANGELOG.md` e `README.md`).

## Linha do tempo

> Versão visual (linha do tempo, sessões, horas e tokens usados) e changelog de cada skill: **[CHANGELOG.md](CHANGELOG.md)**.

### 27/11/2026: nasce o contrato de estilo
- **16:44** `contrato-de-estilo`: padrão de design para qualquer interface (site, app, desktop).
- **17:50** `check.mjs` (axe-core, alvos de toque, rolagem, texto cortado, foco, cor solta) e `shoot.mjs` (antes/depois em 360/768/1440 px); modos rápido e completo.
- **17:58** Rubrica 4/6/8/10, avaliador separado que só vê as imagens, limite de 4 rodadas e `playwright-core` + `axe-core` vendorizados.

### 28/11/2026, madrugada: três pilares
- **00:56** Renomeado para **banca-selo**. Nasce a **banca-selo-backend**: checagens em paralelo com cache por impressão digital, `probe.mjs` (contrato antes/depois), `bench.mjs` (desempenho, conectividade/recursos, console medidos) e avaliador P0–P3.
- **02:18** Design ganha reflow 320 px, tipografia, modo escuro e diff visual; backend ganha `mutate.mjs` (teste de mutação com diário de recuperação).
- **02:36** Nasce a **banca-selo-auditoria**: auditoria universal (segredos, sharp edges, supply chain, grafo de arquitetura, hotspots do git) com verificação anti-falso-positivo (`fp-check`).

### 28/11/2026, dia: a banca audita a si mesma
A própria `banca-selo-auditoria` foi rodada nas 3 skills, e cada achado foi corrigido com teste. Depois, um **avaliador independente** (que não escreveu o código) deu a nota.

**Rodada 1, diagnóstico** (10 achados). Os mais graves:
- projeto Java/PHP/Ruby levava teto falso de "sem teste";
- segredo em `.json`/`.md`/`.env` passava sem ser visto;
- regra de SQL acusava `hash.update(...)`;
- o diário da mutação podia apagar edição;
- a auditoria era uma cópia do backend que já tinha divergido.

**Rodada 2, correção**
- **Stacks:** 10 stacks e monorepo (Node, Python, Go, Rust, Java/Kotlin, .NET, PHP, Ruby, Swift, C/C++); ferramenta ausente vira `nao-verificado`, nunca "sem teste".
- **Segredos:** também em `.json`, `.md`, `.yaml` e `.env`, e nas últimas 200 versões do git; mais provedores (GitLab, HuggingFace, webhooks Slack/Discord, Telegram, Twilio, Azure, PyPI).
- **Detectores novos:** segredo no log, JWT sem verificar, `Math.random` para token, Actions sem `permissions`, segredo em `ENV` do Docker. SQL só com forma real de SQL.
- **Backend, sondas OWASP API Top 10** (ideia do `usestrix/strix@api-security-testing`): rota que responde sem autenticação, BOLA/IDOR com o token de outro usuário (`--header-b`), stack trace na resposta, cabeçalho que revela tecnologia, rota inexistente sem 404.
- **Design, Core Web Vitals no celular** (ideia do `cloudflare/skills@web-perf`): LCP/CLS/TBT/FCP/TTFB com CPU 4x mais lenta e 4G lenta, mais compressão, cache, imagem pesada ou sem dimensão e CSS/JS bloqueando a pintura.
- **Supply chain:** `package-lock.json` da design, `tools/verificar-vendor.mjs` (115 arquivos idênticos ao tarball oficial do npm), CI Linux + Windows e Dependabot com Actions fixadas por SHA.
- **Testes:** 34 testes + lint próprio.
- **Bugs reais que os testes acharam:**
  - `git check-ignore` com `\` no Windows (arquivo ignorado parecia exposto);
  - `NODE_TEST_CONTEXT` herdado fazia teste quebrado do projeto parecer passar.

**Avaliador independente, nota 4 a 9** (nenhuma 10). O pior:
- **P0:** com `--sem-executar`, um `json.py` plantado no projeto auditado ainda executava;
- **P1:** segredos ignorados em `bin/`, `env/` e `build/`;
- **P1:** backend sem manifesto saía limpo.

**Rodada 3, correção dos achados do avaliador**
- **Segurança:**
  - sonda do Python isolada (`-I`, fora do projeto) e ferramentas que buildam o projeto puladas com `--sem-executar` (P0 provado antes e depois);
  - `core.fsmonitor` desligado (o `.git/config` de terceiros não executa nada);
  - busca de segredo em `bin/`, `env/`, `build/`, `out/` e `target/`;
  - `banca:ok` nunca esconde segredo;
  - Playwright só da pasta da skill;
  - diário da mutação nunca escreve fora do projeto.
- **Confiabilidade:**
  - código sem manifesto e sem teste nunca sai limpo;
  - auth/BOLA só viram teto em rota marcada com `--protegidas`;
  - probe sem resposta = contrato não verificado;
  - LCP nulo = "não medido";
  - falha de execução sai com código 2;
  - `.tf` escapado e `--out` do arch corrigido;
  - mutantes de Rust ignoram genéricos.
- **Arquitetura:** código compartilhado dividido em `scripts/comum/` (processo, git, arquivos, segredos, plano, detectores), uma definição só de arquivo de teste, formatação com Prettier e nenhuma linha acima de 220 caracteres.
- **Testes:** **51 testes** (auditoria 29, backend 14, design 8). Cada correção tem um teste que falharia sem ela.

### 28/11/2026, tarde: visual, entrada única e auditoria 8+
- **11:26 – 12:45 · Publicação, visual e GIFs:** PR #1 merged na `main`, CI verde em Linux e Windows, novas artes (`banner.png`, `fluxo.png`, `auditoria-arquitetura.png`), GIF em 4 atos (`demo-banca-selo.gif`) incluindo auditoria e linha do tempo, ordem **Como funciona** acima da linha do tempo, logo animado `SKL Kubernetes` nos créditos (`skl-creditos.gif`) e linha do tempo SVG desktop/mobile (`linha-do-tempo.svg`, `linha-do-tempo-mobile.svg`).
- **12:45 – 14:29 · Entrada única `/banca-selo` e auditoria 8+:** nasce a skill `banca-selo` com detecção automática de projeto (front/back/fullstack/geral), triagem `--rapido` em todas as skills, grade conservadora (`estimativa` vs `alvo`) e histórico/backup seguro em `out/historico/` (`GUIA.md`). Auditoria sistemática encontrou e corrigiu 5 bugs + 3 achados do avaliador independente (CI da `banca-selo`, `detectores.mjs`, `.gitignore` e `README.md`), fechando **56 testes** (auditoria 29, backend 14, design 8, banca-selo 5) e todas as notas em **8+**.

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

<p align="center">
  <img src="assets/skl-creditos.gif" alt="SKL Developers · SKL Kubernetes — cluster de qualidade banca-selo" width="100%">
</p>

**SKL Developers.**
