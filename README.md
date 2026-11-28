# Banca-selo

Duas skills para Claude Code (e Antigravity) que funcionam como uma banca avaliadora: o trabalho só recebe o selo de entrega quando todas as notas chegam a 8+.

| Skill | Para quê | Comando |
|---|---|---|
| `banca-selo-design` | Interface: site, app web, app mobile, programa desktop | `/banca-selo-design` |
| `banca-selo-backend` | Backend: API, serviço, worker, script, CLI, migração | `/banca-selo-backend` |

As duas seguem o mesmo método:

- Checagens automáticas que limitam a nota. Falha automática não passa de 6.
- Rubrica com âncoras 4/6/8/10, para a nota não ser chute.
- Avaliador separado: um subagente que não viu a conversa.
- Antes/depois.
- Modo rápido para ajustes e completo para trabalho novo, com no máximo 4 rodadas e relatório de parada.

> Antes se chamavam `contrato-de-estilo` e `contrato-de-backend`. O link antigo do repositório redireciona para este.

## Instalar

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

## banca-selo-design

Critérios avaliados:

- hierarquia
- legibilidade no celular
- consistência
- espaçamento
- estados
- acessibilidade
- fidelidade à marca
- movimento

O que vem junto:

- `scripts/check.mjs` faz as checagens automáticas:
  - axe-core (WCAG 2.1 AA);
  - alvos de toque menores que 44 px;
  - rolagem horizontal;
  - texto cortado;
  - foco visível navegando com Tab;
  - cor solta fora dos tokens.
- `scripts/shoot.mjs` captura a página inteira em 360/768/1440 px e monta o antes/depois lado a lado, na mesma escala.
- `playwright-core` e `axe-core` já vêm em `node_modules/` (13 MB). O navegador usado é, nesta ordem: o Chromium do Playwright, o Chrome, o Edge, ou um Chromium baixado sozinho.

```bash
node ~/.claude/skills/banca-selo-design/scripts/check.mjs --url http://localhost:4321 --pages /,/contato --src src
node ~/.claude/skills/banca-selo-design/scripts/shoot.mjs --url http://localhost:4321 --label before
node ~/.claude/skills/banca-selo-design/scripts/shoot.mjs --compare out/before out/after
```

## banca-selo-backend

Critérios avaliados:

- correção
- contrato
- tratamento de erros
- segurança
- dados
- observabilidade
- desempenho
- conectividade e recursos
- saída no console
- manutenção

Os três últimos antes de manutenção são **medidos**, não estimados. Não tem dependências.

`scripts/check.mjs` detecta a stack (Node, Python, Go, Rust) e roda só o que o projeto já tem: testes, tipos, lint e audit, em paralelo. Na varredura, ele:

- lê só as linhas que o diff adicionou;
- procura segredo, arquivo de credencial fora do `.gitignore`, sobra de debug e conflito de merge;
- lista suspeitas para o avaliador: SQL montado com string, HTTP sem timeout, `catch` vazio e outras.

Rodar de novo sem mudar o código leva menos de 1 s, porque o resultado fica em cache.

`scripts/probe.mjs` compara as rotas antes e depois: status e formato da resposta (chaves e tipos). Ele acusa campo removido e tipo que mudou.

`scripts/bench.mjs` dá a nota medida de três critérios:

- **Desempenho:** p95 dentro do orçamento, quanto piora sob carga e vazão. Só acusa regressão quando passa do ruído.
- **Conectividade e recursos:** erros, keep-alive, compressão, e a CPU, memória, threads e handles do processo do servidor.
- **Saída no console:** linhas por requisição, stack trace, segredo no log, data/hora e nível. Precisa do log do servidor em `--log`.

Por segurança, só faz GET e só aceita `localhost`, a não ser com `--allow-write` ou `--allow-remote`.

```bash
node ~/.claude/skills/banca-selo-backend/scripts/check.mjs
node ~/.claude/skills/banca-selo-backend/scripts/probe.mjs --url http://localhost:3000 --routes "GET /health,GET /api/itens" --label before
node ~/.claude/skills/banca-selo-backend/scripts/bench.mjs --url http://localhost:3000 --routes "GET /health" --label after --log out/server.log
node ~/.claude/skills/banca-selo-backend/scripts/bench.mjs --compare out/bench/before.json out/bench/after.json
node ~/.claude/skills/banca-selo-backend/scripts/check.mjs --probe out/probe/compare.json --bench out/bench/compare.json
```

## Deixar como padrão de entrega

Adicione ao `~/.claude/CLAUDE.md`:

```markdown
## Banca-selo (padrão de entrega)

- Ao terminar qualquer tarefa que altere interface (tela, página, componente, estilo) em qualquer projeto, aplicar a skill `banca-selo-design` antes de declarar pronto.
- Rodar o loop de notas nas telas afetadas. Só entregar com todas as notas 8+, junto da tabela de notas e do antes/depois.
- Tarefas de backend: aplicar `banca-selo-backend` quando pedido.
```

## Antigravity

As duas skills também estão no pacote [antigravity-skills](https://github.com/mbello1998/antigravity-skills). A `banca-selo-design` vem com uma regra `always_on`.

## Licenças

Skills: MIT. Dependências inclusas na `banca-selo-design`: `playwright-core` (Apache-2.0) e `axe-core` (MPL-2.0), com as licenças originais em `node_modules/`.

## Créditos

SKL Developers.
