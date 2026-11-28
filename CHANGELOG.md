# Changelog · banca-selo

As quatro skills (`banca-selo`, `design`, `backend`, `auditoria`) do primeiro rascunho até a versão auditada por ela mesma.
Horários de Brasília (UTC−3).

## Linha do tempo

```mermaid
timeline
    title banca-selo, de 27/11 a 28/11/2026
    section 27/11 · tarde
        16:44 : contrato-de-estilo nasce (padrão de design para qualquer interface)
        17:50 : check.mjs (axe, toque, rolagem, foco, cor solta) e shoot.mjs (antes/depois)
        17:58 : rubrica 4/6/8/10, avaliador separado, limite de 4 rodadas
    section 28/11 · madrugada
        00:56 : vira banca-selo · nasce a banca-selo-backend (check, probe, bench)
        02:18 : design com reflow, tipografia, modo escuro · backend com mutação
        02:36 : nasce a banca-selo-auditoria (segredos, supply chain, arquitetura)
    section 28/11 · manhã
        Rodada 1 : diagnóstico das 3 skills pela própria auditoria (10 achados)
        Rodada 2 : 10 stacks, segredos no git, OWASP API, Web Vitals, 34 testes, CI
        Avaliador independente : notas 4 a 9 · P0 de execução de código achado
        Rodada 3 : P0 fechado, scripts/comum, 51 testes, instalado
    section 28/11 · tarde
        Visual e GIFs : PR #1 merged, artes, GIF 4 atos, SKL Kubernetes GIF, linha do tempo SVG
        Entrada única 8+ : /banca-selo, triagem --rapido, out/historico/ + backup, 56 testes, tudo 8+
```

## Quanto custou chegar aqui

Medido nos transcripts do Claude Code (campo `usage` de cada resposta), de 27/11 16:17 a 28/11 11:18.

| Métrica | Valor |
|---|---|
| Sessões principais | 6 |
| Subagentes (avaliadores e verificações) | 14 |
| **Tempo ativo** (pausas de mais de 15 min fora da conta) | **5 h 41 min** nas sessões principais, mais ~32 min de subagentes em paralelo |
| Janela total (primeira à última mensagem) | ~19 h, com a madrugada no meio |
| Respostas do modelo | 1.060 |
| **Tokens gerados (saída)** | **1,21 milhão** |
| Tokens de entrada novos | 2.367 |
| Tokens gravados em cache | 4,27 milhões |
| Tokens lidos do cache (contexto reaproveitado) | 304,4 milhões |
| **Total processado** | **~310 milhões** |

Quase tudo é leitura de cache: o contexto da conversa é reenviado a cada resposta e sai mais barato pelo cache. Ficaram fora da conta o tempo humano fora da sessão e o uso no Antigravity (Gemini), que não registra tokens nesses arquivos.

```mermaid
gantt
    title Sessões de trabalho (tempo ativo)
    dateFormat YYYY-MM-DD HH:mm
    axisFormat %d/%m %H:%M
    section design
    contrato-de-estilo, check, shoot, rubrica  :done, 2026-11-27 16:17, 63m
    revisão do contrato (paralela)             :done, 2026-11-27 16:40, 58m
    ajustes e avaliadores                      :done, 2026-11-27 18:15, 28m
    section backend + auditoria
    banca-selo, backend, mutação, auditoria    :done, 2026-11-27 21:59, 109m
    section revisão
    rodadas 1-3, testes, CI, avaliador         :done, 2026-11-28 09:55, 83m
```

---

## banca-selo-design

### 2.0.0 · 28/11/2026, revisão auditada
- **Novo:**
  - **Core Web Vitals no celular** (360 px, CPU 4x mais lenta, 4G lenta): LCP, CLS, TBT, FCP e TTFB pelos limites do web.dev.
  - Teto em `desempenho` quando LCP > 4 s, CLS > 0,25 ou TBT > 600 ms.
  - Na rede: CSS/JS bloqueando a pintura, imagem sem `width`/`height`, imagem pesada, texto sem compressão e estático sem cache.
  - Critério `desempenho` na rubrica e no avaliador.
- **Supply chain:**
  - `package-lock.json` com sha512.
  - `tools/verificar-vendor.mjs` prova que os 115 arquivos de `node_modules/` são idênticos ao tarball oficial do npm.
  - Instalação automática por `npm ci --ignore-scripts`.
- **Segurança:** só carrega `playwright-core`/`axe-core` da pasta da skill, nunca do projeto avaliado.
- **Confiabilidade:**
  - métrica que o navegador não reporta sai como "não medido", nunca como "bom";
  - falha de execução sai com código 2 e mensagem curta (o código 1 fica só para teto);
  - alvo de toque cita o AAA (44 px) e o AA (24 px).
- **Testes:** 8 testes com Chrome de verdade (página boa sem teto, página ruim com teto, Web Vitals por HTTP, shoot/compare, vendor) e lint próprio.
- **Requisito:** Node 20+ (exigência do `playwright-core`).

### 1.1.0 · 28/11/2026 02:18
- Reflow em 320 px (WCAG 1.4.10), tipografia medida, contraste no modo escuro, miniatura borrada e diff visual (`*.diff.png` + `diff.json`).

### 1.0.0 · 28/11/2026 00:56
- `contrato-de-estilo` passa a se chamar **banca-selo-design**.

### 0.3.0 · 27/11/2026 17:58
- Rubrica 4/6/8/10, avaliador separado que só vê as imagens, limite de 4 rodadas e dependências vendorizadas.

### 0.2.0 · 27/11/2026 17:50
- `check.mjs` (axe-core, alvos de toque, rolagem, texto cortado, foco, cor solta) e `shoot.mjs` (360/768/1440 px), modos rápido e completo.

### 0.1.0 · 27/11/2026 16:44
- Primeira versão: padrão de design para qualquer interface.

---

## banca-selo-backend

### 2.0.0 · 28/11/2026, revisão auditada
- **Segurança, sondas do OWASP API Top 10 no `probe.mjs`:**
  - rota que responde sem autenticação;
  - BOLA/IDOR com o token de outro usuário (`--header-b`);
  - stack trace na resposta, `X-Powered-By`/versão no `Server`, falta de `nosniff` e rota inexistente sem 404.
  - Viram teto só nas rotas marcadas com `--protegidas`; sem `--header`/`--header-b`, vão para "não verificado".
- **Segurança, no `check.mjs`:**
  - `--sem-executar` para repositório de terceiros;
  - sonda do Python isolada;
  - git com `core.fsmonitor` desligado;
  - segredos também em `.json`, `.md`, `.yaml`, `.env`, `bin/` e `env/`.
- **Cobertura:**
  - 10 stacks (Node, Python, Go, Rust, Java/Kotlin, .NET, PHP, Ruby, Swift, C/C++) e subprojetos de monorepo tocados pelo diff;
  - código sem manifesto e sem teste nunca sai limpo;
  - probe sem resposta = contrato não verificado.
- **`bench.mjs`:** registra rota sem limite de taxa (OWASP API4) em `observacoes`; timeouts no netstat/lsof.
- **`mutate.mjs`:**
  - o diário nunca sobrescreve edição feita depois de uma queda e nunca escreve fora do projeto;
  - `--cmd` aceita aspas;
  - mutantes de Rust ignoram genéricos.
- **Detectores:** SQL só com forma real de SQL (`hash.update` deixou de ser falso positivo), segredo no log, JWT sem verificar, `Math.random` para token.
- **Testes:** 14 testes com servidor HTTP de verdade (contrato, OWASP, bench, mutação, diário) e lint próprio.

### 1.1.0 · 28/11/2026 02:18
- `mutate.mjs` (teste de mutação com diário de recuperação), `references/seguranca.md`, defeitos de contrato (`casing-misto`, `erro-com-status-200`).

### 1.0.0 · 28/11/2026 00:56
- Primeira versão: checagens em paralelo com cache por impressão digital, `probe.mjs` (contrato antes/depois), `bench.mjs` (desempenho, conectividade/recursos e console medidos) e avaliador P0–P3.

---

## banca-selo-auditoria

### 2.0.0 · 28/11/2026, revisão auditada
- **Segurança:**
  - `--sem-executar` de verdade: nada do projeto auditado roda, nem a sonda do Python nem as ferramentas que buildam o projeto. O P0 foi provado com um `json.py` plantado, antes e depois da correção.
  - git com `core.fsmonitor=false` e `--no-textconv`.
  - Segredos nas **últimas 200 versões do git** e em `bin/`, `env/`, `build/`, `out/` e `target/`; mais provedores (GitLab, HuggingFace, webhooks, Telegram, Twilio, Azure, PyPI).
  - `banca:ok` nunca esconde segredo.
- **Cobertura:**
  - 10 stacks e monorepo; ferramenta ausente vira `nao-verificado`, nunca "sem teste".
  - Grafo de imports para Go, Rust, Java/Kotlin, PHP (PSR-4) e Ruby; linguagem sem resolvedor vira `grafoNaoCoberto`.
  - `deps.mjs` cobre subprojetos, `requirements.txt` sem `==`, composer, bundler, Swift e Maven/Gradle.
- **Detectores novos:** GitHub Actions sem `permissions`, segredo em `ENV` do Docker, `bypassPermissions` de agente, links quebrados em qualquer `.md`.
- **Arquitetura:**
  - código compartilhado com o backend em `scripts/comum/` (processo, git, arquivos, segredos, plano, detectores), sincronizado por `tools/sync-comum.mjs` e conferido por teste;
  - uma definição só de arquivo de teste.
- **Bugs reais achados pelos testes:**
  - `git check-ignore` com `\` no Windows;
  - `NODE_TEST_CONTEXT` herdado fazia teste quebrado parecer passar.
- **Testes:** 29 testes (cada detector com caso que pega e caso que não pega, mais as regressões do avaliador) e lint próprio, que pega import não usado, função usada sem import, `catch` vazio sem motivo e linha longa.

### 1.0.0 · 28/11/2026 02:36
- Primeira versão: auditoria universal (`audit.mjs`, `arch.mjs`, `deps.mjs`), `fp-check` anti-falso-positivo, rubrica de 8 critérios e modos diagnóstico e correção.

---

## Repositório

- **28/11/2026:**
  - CI no GitHub Actions: Linux e Windows, Node 20/22/24, lint, testes, `sync-comum --check`, `verificar-vendor`, `npm audit` e a auditoria rodando no próprio repo, toda segunda e em todo PR. Actions fixadas por SHA.
  - Dependabot para o npm da design e para as Actions.
  - Prettier.
  - README com a seção Desenvolvimento e a linha do tempo.
