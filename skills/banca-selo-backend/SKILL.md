---
name: banca-selo-backend
description: Use ao terminar trabalho de backend (endpoint, API, serviço, worker, fila, regra de negócio, banco, migração, integração, job, script, CLI) antes de declarar pronto, ou quando o usuário pedir "revisa o backend", "deixa isso robusto", "testa a API", "a API está lenta", "tem falha de segurança na API?", "aplica a banca-selo no backend", "passa na banca", "aplica o contrato de backend" ou invocar /banca-selo-backend. Tarefa que mexe em backend e interface: esta no backend e banca-selo-design nas telas; repositório inteiro: banca-selo-auditoria.
---

# Banca-selo · backend

Irmão do `banca-selo-design`, para o que não tem tela: API, serviço, worker, fila, script, CLI, migração.
O objetivo é entregar código correto, seguro e observável sem quebrar quem já usa.

## 0. Padrão de entrega

Ao terminar uma tarefa de backend:

1. Não declarar "pronto" ainda.
2. Escolher o modo (seção 1) e rodar o loop dele no que a tarefa mexeu (não no projeto inteiro).
3. Se alguma nota ficar abaixo de 8, corrigir antes de entregar. Se bater o limite de rodadas, entregar com o relatório de parada da seção 1.
4. Entregar com a tabela de notas final, o resultado do `check.mjs` e o antes/depois das rotas (quando houver API).

Tarefa que mexe em backend **e** interface: este contrato no backend, `banca-selo-design` nas telas.

### 0.1 Triagem rápida na chamada direta (antes do fluxo completo)

Quando o usuário chamar `/banca-selo-backend` diretamente num projeto ("revisa o backend", "passa a banca no backend"):
1. Rode primeiro o olhar rápido sem subir servidor nem rodar `bench`/`mutate`: `node "${CLAUDE_SKILL_DIR}/../banca-selo/scripts/triagem.mjs" --pilar backend --out out/triagem.json --historico` (ou `check.mjs --rapido`).
2. Mostre os pontos ruins, a grade conservadora (`estimativa atual` vs `alvo realista`, sem prometer `10`) e o caminho de `out/historico/GUIA.md`.
3. Peça o aceite do usuário antes de editar código ou rodar `probe`/`bench`/`mutate`/4 rodadas. Ao final das rodadas normais, salve o comparativo com `historico.mjs`.

### O "antes" quando a tarefa já terminou

1. **Capturar no início da próxima vez.** Ao começar qualquer tarefa com API, rodar `probe.mjs --label before` antes de editar.
2. **Recuperar do git.** `git worktree add out/_before HEAD`, instalar as dependências **dentro** do worktree (`npm ci`, `pip install -r ...`, etc.), subir o servidor dele numa porta diferente, rodar `probe.mjs --label before` contra essa porta, derrubar o servidor e `git worktree remove out/_before`. Não usar `git stash` nem `checkout` na pasta de trabalho.
3. **Sem antes.** Entregar só o "depois" e dizer explicitamente que não houve comparação.

## 1. Modos

| | Rápido | Completo |
|---|---|---|
| Quando | Correção de bug, ajuste em endpoint existente, refatoração pequena, até ~3 arquivos | Endpoint ou serviço novo, mudança de schema/migração, integração externa, autenticação, pedido explícito |
| `check.mjs` | Obrigatório | Obrigatório |
| `probe.mjs` | Só as rotas tocadas, se houver API | Todas as rotas tocadas e as vizinhas que dependem do mesmo código |
| `bench.mjs` | Só se a tarefa mexeu em caminho quente (consulta, laço, cache, I/O) | Sempre que houver API, antes e depois |
| `mutate.mjs` | Só se mexeu em regra de negócio (condição, cálculo, limite) | Sempre, na última rodada antes de entregar |
| Notas | Você mesmo, com a rubrica, só nos critérios que a tarefa tocou | Avaliador separado (subagente), com a rubrica, em todos os critérios |
| Rodadas | 1 rodada; se algo ficar < 8, corrige e roda de novo só o `check.mjs` | Até todas as notas 8+, **no máximo 4 rodadas** |
| Entrega | 1 linha por critério tocado + falhas corrigidas | Tabela completa + antes/depois + o que mudou por rodada |

Na dúvida entre os dois, usar o rápido e dizer ao usuário que o completo está disponível.
Mexeu em autenticação, permissão, pagamento ou migração destrutiva: sempre completo.

### Limite de rodadas (modo completo)

Uma rodada = corrigir → `probe.mjs` → `bench.mjs` → (`mutate.mjs`) → `check.mjs --probe --bench --mutacao` → avaliador. Na 4ª rodada, se ainda houver nota < 8, **parar** e entregar com este relatório, sem começar a 5ª:

```
Parei na rodada 4 de 4.
Notas finais: <tabela>
Ainda abaixo de 8:
- <critério> (<nota>) — o que trava: <causa concreta> — o que resolveria: <decisão ou recurso que falta>
Evolução: rodada 1 <média> → 2 <média> → 3 <média> → 4 <média>
```

Pare antes da 4ª também se duas rodadas seguidas não subirem nenhuma nota: o problema não é de execução. Geralmente falta um requisito, um ambiente de teste, uma credencial ou uma decisão do usuário. Diga qual.

## 2. Ferramentas

Scripts em `${CLAUDE_SKILL_DIR}/scripts/` (`${CLAUDE_SKILL_DIR}` = a pasta deste `SKILL.md`; se a variável não expandir, use o caminho real — no Claude Code `~/.claude/skills/banca-selo-backend`, no Antigravity `~/.gemini/config/plugins/claude-skills/skills/banca-selo-backend`). Só precisam de Node 18+, sem instalação. Rodar sempre na raiz do projeto.

### Checar

```bash
node "${CLAUDE_SKILL_DIR}/scripts/check.mjs"              # diff contra HEAD + arquivos novos
node "${CLAUDE_SKILL_DIR}/scripts/check.mjs" --base main  # diff contra outro ref
node "${CLAUDE_SKILL_DIR}/scripts/check.mjs" --src src --full   # sem git ou projeto inteiro
```

- Detecta a stack (Node, Python, Go, Rust, Java/Kotlin, .NET, PHP, Ruby, Swift, C/C++) e roda **só o que o projeto já tem**: testes, tipos, lint, audit. Não instala nada. Em monorepo, roda na raiz e em cada subprojeto que o diff tocou. Repositório de terceiros: `--sem-executar` (não roda o código do projeto; correção fica `nao-verificado`, com teto). As etapas rodam em paralelo (`--jobs 3`; Go/Rust uma por vez); o audit fica em cache por 24 h pela hash do lockfile, e testes/tipos/lint ficam em cache pela impressão digital do código: rodar o check de novo sem mudar nenhum arquivo leva menos de 1 s (`--no-cache` refaz tudo).
  - Node: scripts `test`, `typecheck`/`tsc --noEmit`, `lint` do `package.json`; `npm audit`.
  - Python: `pytest` (respeita `pytest.ini`/`testpaths`; sem config, roda só `tests/` e avisa dos `test_*.py` soltos na raiz, que costumam ser E2E), `mypy`/`pyright`, `ruff`/`flake8` (se configurados); `pip-audit` se instalado.
  - Go: `go test`, `go vet`, `golangci-lint`, `govulncheck`. Rust: `cargo test`, `check`, `clippy`, `audit`.
  - JVM: `mvn`/`mvnw`/`gradle`/`gradlew test`. .NET: `dotnet test` + pacotes vulneráveis. PHP: `composer test`/phpunit, phpstan, `composer audit`. Ruby: rspec/`rake test`, rubocop, bundle-audit. Swift: `swift test`. C/C++: `ctest`.
  - Stack reconhecida sem a ferramenta instalada sai `nao-verificado` com o motivo, nunca "sem teste".
- Cada etapa sai como `passou`, `falhou`, `nao-configurado` ou `nao-verificado` (ex.: audit offline). **"Não configurado" nunca conta como passou.**
- Varre só as linhas adicionadas no diff, ignorando mudança só de indentação (dívida antiga não trava a tarefa nova). `--base main` compara com o merge-base, como `git diff main...HEAD`; ref inexistente para com erro.
  - **Tetos:** segredo no código, em `.json`, `.md`, `.yaml` ou `.env.example` do diff (o valor nunca é impresso; segurança ≤ 4), `.env` ou arquivo de credencial (`client_secret*.json`, `token.json`, `*.pem`, `cookies.txt`, `id_rsa`...) fora do `.gitignore`, sobra de debug (`console.log`, `print(`, `debugger`, `pdb`, `dbg!`...), marcador de conflito de merge.
  - Em arquivo de CLI/script (`argparse`, `click`, `sys.argv`, shebang, pasta `bin/`/`scripts/`, ou `if __name__ == "__main__"` sem subir servidor), `print`/`console.log` é o produto: vira suspeita, não teto.
  - **Suspeitas** (não limitam nota, vão pro avaliador): SQL montado com string, `catch`/`except` vazio, HTTP sem timeout (`requests`, `httpx`, `urlopen`, `http.Get`), subprocesso sem timeout, conexão aberta por chamada (sem pool), sleep bloqueante, TODO novo, CORS `*`, TLS desligado, `eval`/`exec`/`shell=True`, segredo no log, JWT decodificado sem verificar, `Math.random`/`random` gerando token. SQL só acusa com forma real de SQL (`SELECT…FROM`, `UPDATE x SET`...), então `hash.update(f"...")` não é falso positivo.
  - Falso positivo: comentário `banca:ok` na linha (o antigo `contrato:ok` ainda vale). Use pouco e só com motivo.
- Saída: resumo no console, `out/check-backend.json` e código de saída 1 se algum critério ficou limitado.
- Testes lentos: `--timeout 600` (segundos por comando; no estouro a árvore de processos é morta). Pular etapa: `--skip audit,lint`.
- Juntar os medidos: `--probe out/probe/compare.json` (quebra → teto 6 em contrato) e `--bench out/bench/compare.json` (nota medida vira teto de desempenho e conectividade-recursos; regressão → teto 6).

### Antes/depois das rotas

Reaproveitar o servidor de dev que já estiver no ar; subir no máximo um.

```bash
node "${CLAUDE_SKILL_DIR}/scripts/probe.mjs" --url http://localhost:3000 --routes "GET /health,GET /api/users/1" --label before
# ... fazer as mudanças ...
node "${CLAUDE_SKILL_DIR}/scripts/probe.mjs" --url http://localhost:3000 --routes "GET /health,GET /api/users/1" --label after
node "${CLAUDE_SKILL_DIR}/scripts/probe.mjs" --compare out/probe/before.json out/probe/after.json
```

- Mede por rota: status, content-type, **formato** da resposta (chaves e tipos, nunca valores) e latência p50/p95 em `--n` requisições (padrão 20).
- `--compare` acusa **quebra**: status mudou de família ou virou 5xx, campo removido, tipo mudou, resposta deixou de ser JSON, mais erros. Campo novo, erro corrigido (5xx → 2xx) e latência são só informação: regressão de desempenho quem acusa é o `bench.mjs --compare`, que mede o ruído.
- Rotas com corpo ou cabeçalho: `--routes-file rotas.json` com `[{ "method": "POST", "path": "/x", "body": {...} }]`. Autenticação: `--header "Authorization: Bearer ..."` (não vai pro JSON).
- **Sondas de segurança (OWASP API Top 10), 1 requisição extra por rota GET:** com `--header`, chama a rota também **sem** autenticação (2xx com o mesmo formato = `responde-sem-autenticacao`, teto em segurança); com `--header-b "Authorization: Bearer <token de OUTRO usuário>"`, chama rota com id no caminho com a outra identidade (mesmo corpo = BOLA/IDOR, teto); acusa stack trace na resposta (teto em segurança e tratamento de erros), `X-Powered-By`/versão no `Server`, falta de `nosniff` e rota inexistente que não dá 404. Sem `--header`/`--header-b`, autenticação/BOLA vão para "não coberto". `--sem-seguranca` desliga. Detalhes em `references/seguranca.md`.
- **Travas:** só GET/HEAD/OPTIONS por padrão. POST/PUT/PATCH/DELETE pedem `--allow-write` e devem rodar contra banco de teste. URL fora de localhost pede `--allow-remote`. Nunca rodar contra produção.
### Nota medida de desempenho, conectividade e recursos

```bash
node "${CLAUDE_SKILL_DIR}/scripts/bench.mjs" --url http://localhost:3000 --routes "GET /health,GET /api/itens" --label before
# ... fazer as mudanças ...
node "${CLAUDE_SKILL_DIR}/scripts/bench.mjs" --url http://localhost:3000 --routes "GET /health,GET /api/itens" --label after
node "${CLAUDE_SKILL_DIR}/scripts/bench.mjs" --compare out/bench/before.json out/bench/after.json
```

- Por rota, em cada nível de concorrência (`--c 1,10`), até `--max-req 600` requisições ou `--duration 4` s, o que vier primeiro (rota rápida mede em fração de segundo): p50/p95/p99, vazão, erros, timeouts, 5xx/429, reuso de conexão (keep-alive), versão HTTP, compressão, cabeçalhos de cache.
- Saída no console: suba o servidor com stdout/stderr num arquivo (`python server.py > out/server.log 2>&1`) e passe `--log out/server.log`. O bench lê só o que entrou durante a carga e pontua linhas por requisição, stack traces, segredos no log (valor omitido), repetição, data/hora e nível, linhas gigantes.
- Do processo do servidor (achado pela porta; ou `--pid`): CPU média, memória (início, pico, depois do repouso), threads e handles. Crescimento que não volta = suspeita de vazamento.
- Rota que aguentou a carga sem nenhum 429 aparece em `observacoes` (OWASP API4: sem limite de taxa); é informação, não nota.
- Gera `notas.desempenho`, `notas.conectividade-recursos` e `notas.console` (1–10, com motivos) pelas faixas da rubrica. Orçamentos: `--budget-p95 200` ms, `--budget-mem 512` MB; ajuste ao que o produto promete.
- Ruído: o nível 1 roda em 3 rodadas (`--rounds`); o `--compare` só acusa regressão quando o p95 piora mais que `--limiar` (25%), mais de 5 ms **e** mais que 2× o ruído. Mudança de desempenho dentro do ruído é neutra: **neutro = reverter**, não manter complexidade que não pagou nada.
- Mesmas travas do probe (só GET e só localhost sem `--allow-write`/`--allow-remote`). **Não** rodar contra rota que chama API externa (YouTube, pagamento, IA): a carga vai pra lá e gera rate limit. Use rota que só lê dados locais.
- Registrar cada tentativa de otimização, inclusive as revertidas, numa tabela `ideia | antes → depois | mantida/revertida | por quê` no CLAUDE.md ou PERF.md do projeto, pra ninguém repetir ideia que já falhou.

### Os testes pegam uma regressão? (mutação)

```bash
node "${CLAUDE_SKILL_DIR}/scripts/mutate.mjs"            # até 8 mutantes nas linhas que o diff adicionou
node "${CLAUDE_SKILL_DIR}/scripts/mutate.mjs" --max 15   # mais mutantes, mais tempo
```

- Cada mutante troca **um** operador numa linha alterada: `==`/`!=`, `<`/`>=`, `and`/`or`, `&&`/`||`, `True`/`False`, `+ 1`/`- 1`. Depois roda os testes. **Morto** quer dizer que os testes pegaram. **Vivo** quer dizer que os testes passaram com o código errado: aquela lógica não está coberta.
- Placar < 50% (com 3+ mutantes) limita **correção** a 6. Mutante vivo vira um teste novo na rodada seguinte.
- Ele mexe nos arquivos do projeto, mas com segurança: o original fica em memória e num diário (`out/.mutacao-em-andamento.json`). A restauração é byte a byte depois de cada mutante, no Ctrl+C e no início da próxima execução, se o processo cair. Na recuperação, só restaura se o arquivo ainda está exatamente como o mutante deixou; se alguém editou depois da queda, nada é sobrescrito e o original vai para `<arquivo>.mutacao-original`. Nunca rode dois ao mesmo tempo. `--cmd` aceita aspas (`--cmd "pytest -k 'nome com espaco'"`).
- Custo: N × o tempo dos testes. Mantenha `--max` baixo em suíte lenta, ou passe `--cmd` com um subconjunto rápido.

### Segurança

Suspeita de segurança do `check.mjs` é padrão de texto, não veredito. Antes de acusar, siga `references/seguranca.md` (método da Sentry/OWASP):
- rastreie se o valor vem do atacante ou da configuração do servidor;
- veja se o framework já protege;
- só reporte confiança alta.

O check prioriza as suspeitas com `[entrada do usuario na linha]`.

- Sem API (worker, script, CLI): o "antes/depois" é a saída dos testes e, se fizer sentido, a saída do comando em uma entrada fixa (`out/before.txt` x `out/after.txt`).

## 3. Antes de mexer em qualquer coisa

1. Identificar o tipo: API HTTP (Express, Fastify, Hono, Nest, FastAPI, Django, Flask, Gin...), worker/fila, script/CLI, serverless (Netlify/Vercel functions), migração.
2. Descobrir como rodar os testes e o servidor de dev. Se o projeto não tem teste nenhum, dizer isso ao usuário logo no começo.
3. Mapear o contrato atual: rotas, formato das respostas, códigos de erro, variáveis de ambiente, schema do banco.
4. Capturar o "antes" com `probe.mjs --label before` (se houver API) e rodar `check.mjs` uma vez para saber o estado de partida.

## 4. Rotas de melhoria

- **Rota A — Contrato primeiro:** validar entrada na borda (schema: zod, pydantic, joi, validator), formato de resposta e de erro padronizado, códigos HTTP certos.
- **Rota B — Caminho infeliz:** para cada operação, o que acontece com entrada inválida, recurso inexistente, sem permissão, dependência fora do ar, timeout, chamada repetida. Cada caso com teste.
- **Rota C — Dados:** transação onde há mais de uma escrita, índice para o que é consultado, migração reversível, nada de N+1 nos laços.
- **Rota D — Operação:** log estruturado nos pontos de decisão, erro com contexto (sem segredo), timeout e retry com limite em toda chamada externa, configuração por variável de ambiente.

Ordem padrão: A → B → C → D.

## 5. Contrato

- **Não quebrar quem usa.** Não remover campo, mudar tipo, renomear rota nem mudar o significado de um status sem pedido explícito. Mudança incompatível = nova versão ou campo novo ao lado do antigo.
- **Não mudar comportamento além do pedido.** Refatoração e tarefa nova não andam no mesmo passo.
- **Toda mudança de comportamento tem teste.** Bug corrigido ganha um teste que falhava antes.
- **Nenhum segredo no código.** Segredo vem de variável de ambiente ou cofre; `.env` no `.gitignore`; `.env.example` com nomes e sem valores.
- **Entrada é hostil.** Validar tipo, tamanho e formato antes de usar. SQL só com parâmetro. Nada de `eval`, `shell=True` ou caminho de arquivo montado com entrada do usuário.
- **Erro nunca vaza interno.** Cliente recebe mensagem e código; stack trace e detalhes vão para o log.
- **Toda chamada externa tem timeout.** Retry só em operação idempotente, com limite e espera crescente.
- **Migração tem volta.** `down` ou plano de reversão escrito; nunca apagar coluna/tabela no mesmo deploy que para de usá-la.
- **Idempotência onde há retry.** Webhook, fila e pagamento aguentam a mesma mensagem duas vezes.

### Defaults proibidos

- `catch (e) {}` / `except: pass` / erro engolido sem log.
- `console.log`/`print` no lugar de logger; log com senha, token, CPF ou cartão.
- `SELECT *` em rota pública; consulta dentro de laço.
- Status 200 com `{ "error": ... }` no corpo; 500 para erro de validação.
- Configuração hardcoded (URL, porta, credencial, limite).
- Teste que só cobre o caminho feliz; teste que depende de rede externa ou da ordem de execução.
- `any`/`# type: ignore` para calar o verificador de tipos.

## 6. Loop antes de entregar

1. Rodar `probe.mjs` e `bench.mjs` (depois) com os `--compare`, `mutate.mjs` quando a tarefa mexeu em regra de negócio, e então `check.mjs --probe out/probe/compare.json --bench out/bench/compare.json --mutacao out/mutacao.json`. Cada falha limita a nota de um critério a **no máximo 6**, sem exceção:

   | Falha automática | Critério limitado a 6 |
   |---|---|
   | Teste falhou ou estourou o tempo | correção |
   | Nenhum teste configurado | correção |
   | Erro de tipo | correção, manutenção |
   | Lint falhou | manutenção |
   | Audit com vulnerabilidade alta/crítica | segurança |
   | Segredo no diff / `.env` fora do `.gitignore` | segurança |
   | Sobra de debug | manutenção; observabilidade se for print/console.log |
   | Marcador de conflito de merge | correção, manutenção |
   | Quebra no `probe.mjs --compare` (não pedida) | contrato |
   | Regressão além do ruído no `bench.mjs --compare` | desempenho |
   | Nota medida do `bench.mjs` | desempenho, conectividade-recursos e console ficam limitados à nota medida (pode ser < 6) |
   | Mutação < 50% no código alterado (`mutate.mjs`, 3+ mutantes) | correção |
   | Status 200 com `error` no corpo (`probe.mjs --compare`) | contrato |
   | Rota responde sem autenticação ou outra identidade lê o mesmo objeto (`probe.mjs`) | segurança |
   | Stack trace na resposta (`probe.mjs`) | segurança, tratamento de erros |
   | Segredo no diff | segurança ≤ 4 |

2. LER `out/probe/compare.json`, `out/bench/compare.json` e `out/check-backend.json`.
3. Dar nota de 1 a 10 usando as âncoras de `references/rubrica.md` (4, 6, 8, 10 por critério), respeitando os tetos do passo 1.
   - **Modo completo:** a nota vem de um avaliador separado que só vê o diff, os relatórios e a rubrica. Prompt e regras em `references/avaliador.md`. Nota final = menor valor entre avaliador e teto. Divergência de 2+ pontos: vale a do avaliador.
   - **Modo rápido:** você mesmo dá a nota, com a rubrica aberta.

   Critérios:
   - correção (faz o que foi pedido, com testes que provam)
   - contrato (compatível com quem já usa; entrada validada; erros padronizados)
   - tratamento de erros (caminho infeliz, timeout, retry, nada engolido)
   - segurança (segredos, injeção, autorização, dependências)
   - dados (transação, índice, migração reversível, idempotência) — pular se não mexeu em dados
   - observabilidade (log estruturado, contexto do erro, sem dado sensível)
   - desempenho (medido: latência no orçamento, escala sob carga, sem regressão; código: sem N+1, sem trabalho repetido)
   - conectividade e recursos (medido: zero erro sob carga, keep-alive, compressão, memória/threads/handles estáveis; código: pool, timeout em toda saída)
   - saída no console (medido: terminal limpo e objetivo sob carga, sem trace, sem segredo, com data/hora e nível)
   - manutenção (legível, tipado, sem duplicação, nomes claros)
4. Corrigir na ordem: todas as falhas automáticas, depois P0/P1 do avaliador, as suspeitas que ele confirmou, o "pedido x entregue", e por fim os demais piores problemas. Repetir até todas as notas serem 8+ (respeitando o limite de rodadas da seção 1).
5. Só então apresentar, com a tabela de notas final, os problemas que **já existiam** (separados do que o diff fez), o que **não foi coberto**, o resultado do `check.mjs` (passou ou o que ficou, incluindo o que saiu como `nao-configurado`/`nao-verificado`) e o resumo do `--compare`. Dizer quem deu a nota (avaliador ou autoavaliação).

## 7. Regras gerais

- **Ordem rápida por rodada:** suba o servidor uma vez e rode `probe` e `bench` em sequência nele; o `check` reaproveita o cache se o código não mudou desde a última execução. Não rode o check (testes) junto com o bench: os dois disputam CPU e o bench mede errado.

- **Saída limpa e objetiva, inclusive a sua.** Os scripts mostram no terminal só o resumo (uma linha por etapa ou critério, tetos e motivos) e guardam o detalhe no JSON de `out/`. Na entrega, faça igual: tabela de notas, uma linha por critério, o que travou e o que falta. Nada de colar log inteiro; cite o arquivo e a linha.

- Manter o CLAUDE.md do projeto atualizado a cada decisão de backend (stack, como rodar testes, formato de erro, convenção de rotas, variáveis de ambiente), sem precisar pedir.
- `out/` não é versionado (adicionar ao `.gitignore`).
- Mudanças grandes vão em etapas pequenas e verificáveis, cada uma com teste passando. Nunca reescrever tudo de uma vez.
- `npm test` e `npm run lint` nesta pasta testam a própria skill (servidor HTTP real, mutação e diário).
- Nunca rodar `probe.mjs` com `--allow-write` nem migração contra banco de produção. Na dúvida sobre qual banco a variável de ambiente aponta, perguntar.
