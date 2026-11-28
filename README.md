<p align="center">
  <img src="assets/banner.png" alt="Banca-selo — selo de entrega 8+ para Design e Backend" width="100%">
</p>

Duas skills para **Claude Code** e **Antigravity** que funcionam como uma banca avaliadora: o trabalho só recebe o selo de entrega quando todas as notas chegam a **8+**.

| Skill | Para quê | Comando |
|---|---|---|
| `banca-selo-design` | Interface: site, app web, app mobile, programa desktop | `/banca-selo-design` |
| `banca-selo-backend` | Backend: API, serviço, worker, script, CLI, migração | `/banca-selo-backend` |

## Como funciona na prática

<p align="center">
  <img src="assets/demo-banca-selo.gif" alt="Demonstração das duas skills rodando testes automáticos, mutação, bench e entrega 8+" width="100%">
</p>

<p align="center">
  <img src="assets/fluxo.png" alt="Fluxo em 4 etapas da Banca-selo" width="100%">
</p>

As duas seguem o mesmo método:

- **Checagens automáticas que limitam a nota:** falha automática trava o critério em **≤ 6** (sem exceção).
- **Rubrica com âncoras 4/6/8/10:** para a nota não ser chute.
- **Avaliador independente:** um subagente separado que não viu a conversa (`Agent` no Claude Code, `invoke_subagent` no Antigravity).
- **Antes e depois:** comparação visual no design (`out/compare/`) e comparação de contrato/carga no backend (`probe.mjs` / `bench.mjs`).
- **Modo rápido vs. completo:** rápido para ajustes pontuais (1 rodada); completo para trabalho novo (até 4 rodadas com relatório de parada).

> Antes se chamavam `contrato-de-estilo` e `contrato-de-backend`. O link antigo do repositório redireciona para este.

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

As duas skills também estão empacotadas no repositório [antigravity-skills](https://github.com/mbello1998/antigravity-skills) (plugin `claude-skills`), com suporte nativo a `invoke_subagent` e regra `always_on` para `banca-selo-design`.

## banca-selo-design

Critérios avaliados: `hierarquia`, `legibilidade-celular`, `consistência`, `espaçamento`, `estados`, `acessibilidade`, `fidelidade à marca` e `qualidade do movimento`.

O que vem junto:

- **`scripts/check.mjs`** faz as checagens automáticas (360 / 1440 px + reflow 320 px):
  - axe-core (WCAG 2.2 AA; boas práticas vão como suspeita);
  - alvos de toque menores que 44 px no celular;
  - rolagem horizontal e reflow em 320 px (WCAG 1.4.10, zoom 400%);
  - texto cortado ou vazando pela borda;
  - tipografia do texto corrido (`< 14 px` no celular vira teto; `< 16 px`, entrelinha `< 1.3` e linha `> 90` caracteres viram suspeita);
  - foco visível navegando com Tab;
  - contraste automático no modo escuro (`prefers-color-scheme: dark` ou `--dark`);
  - cor solta fora dos tokens (`--src` / `--tokens`).
- **`scripts/shoot.mjs`** captura a página inteira em 360/768/1440 px, estados interativos (`--click` / `--estado`), modo escuro e a miniatura borrada da primeira dobra (`out/<label>/squint/`, teste dos 2 segundos). No `--compare`, monta o antes/depois lado a lado na mesma escala e gera `*.diff.png` + `diff.json` (% de pixels alterados).
- **`playwright-core` e `axe-core`** já vêm em `node_modules/` (13 MB). O navegador usado é, nesta ordem: o Chromium do Playwright, o Chrome, o Edge, ou um Chromium baixado sozinho.

```bash
node ~/.claude/skills/banca-selo-design/scripts/check.mjs --url http://localhost:4321 --pages /,/contato --src src
node ~/.claude/skills/banca-selo-design/scripts/shoot.mjs --url http://localhost:4321 --pages /,/contato --label before
node ~/.claude/skills/banca-selo-design/scripts/shoot.mjs --url http://localhost:4321 --pages /,/contato --label after
node ~/.claude/skills/banca-selo-design/scripts/shoot.mjs --compare out/before out/after
```

## banca-selo-backend

Critérios avaliados: `correção`, `contrato`, `tratamento de erros`, `segurança`, `dados`, `observabilidade`, `desempenho`, `conectividade-recursos`, `saída no console` e `manutenção`.

Os critérios `desempenho`, `conectividade-recursos` e `console` são **medidos**, não estimados. Zero dependências externas (só Node 18+).

- **`scripts/check.mjs`** detecta a stack (Node, Python, Go, Rust) e roda em paralelo só o que o projeto já tem (testes, tipos, lint e audit, com cache por impressão digital do código e lockfile):
  - lê apenas as linhas que o diff adicionou;
  - procura segredo, arquivo de credencial fora do `.gitignore`, sobra de debug e conflito de merge;
  - lista suspeitas priorizando entrada controlada pelo usuário (SQL com string, HTTP/subprocess sem timeout, desserialização insegura, XSS cru, `catch` vazio, etc.) para análise pelo guia `references/seguranca.md` (método Sentry/OWASP);
  - consolida `--probe`, `--bench` e `--mutacao`.
- **`scripts/probe.mjs`** compara rotas antes e depois (status e formato das chaves/tipos, nunca valores) e detecta defeitos de contrato (`casing-misto` e `erro-com-status-200`).
- **`scripts/bench.mjs`** dá a nota medida de:
  - **Desempenho:** p95 dentro do orçamento, degradação sob carga e vazão, acusando regressão apenas quando passa do ruído medido;
  - **Conectividade e recursos:** erros, keep-alive, compressão, CPU, memória (início/pico/repouso), threads e handles;
  - **Saída no console:** linhas/req, stack trace, segredo no log e formato com data/hora e nível (`--log`).
- **`scripts/mutate.mjs`** aplica mutação nas linhas alteradas do diff (`==`/`!=`, `<`/`>=`, `and`/`or`, `+ 1`/`- 1`...) e mede quantas regressões os testes pegam (`< 50%` com 3+ mutantes limita `correção` a 6). Restaura o original byte a byte e recupera de queda via diário (`out/.mutacao-em-andamento.json`).

Por segurança, `probe.mjs` e `bench.mjs` só fazem `GET`/`HEAD`/`OPTIONS` e só aceitam `localhost` sem `--allow-write` / `--allow-remote`.

```bash
node ~/.claude/skills/banca-selo-backend/scripts/check.mjs
node ~/.claude/skills/banca-selo-backend/scripts/probe.mjs --url http://localhost:3000 --routes "GET /health,GET /api/itens" --label before
node ~/.claude/skills/banca-selo-backend/scripts/bench.mjs --url http://localhost:3000 --routes "GET /health" --label after --log out/server.log
node ~/.claude/skills/banca-selo-backend/scripts/mutate.mjs --max 8
node ~/.claude/skills/banca-selo-backend/scripts/check.mjs --probe out/probe/compare.json --bench out/bench/after.json --mutacao out/mutacao.json
```

## Deixar como padrão de entrega

Adicione ao `~/.claude/CLAUDE.md` (no Antigravity, a regra já vem ativa no plugin `claude-skills`):

```markdown
## Banca-selo (padrão de entrega)

- Ao terminar qualquer tarefa que altere interface (tela, página, componente, estilo) em qualquer projeto, aplicar a skill `banca-selo-design` antes de declarar pronto.
- Rodar o loop de notas nas telas afetadas. Só entregar com todas as notas 8+, junto da tabela de notas e do antes/depois.
- Tarefas de backend: aplicar `banca-selo-backend` quando pedido.
```

## Licenças

Skills: MIT. Dependências inclusas na `banca-selo-design`: `playwright-core` (Apache-2.0) e `axe-core` (MPL-2.0), com as licenças originais em `node_modules/`.

## Créditos

SKL Developers.
