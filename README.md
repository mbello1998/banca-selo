# Contrato de estilo

Skill para Claude Code que mantém um padrão elevado de design em qualquer interface: site, app web, app mobile ou programa desktop.

Ela mapeia o sistema visual atual, extrai tokens, corrige componentes e telas, e só entrega depois de um loop de screenshots antes/depois com notas de 1 a 10 até tudo ficar 8+.

## Instalar

Windows (PowerShell):

```powershell
git clone https://github.com/mbello1998/contrato-de-estilo
Copy-Item -Recurse contrato-de-estilo\skills\contrato-de-estilo $HOME\.claude\skills\
```

macOS / Linux:

```bash
git clone https://github.com/mbello1998/contrato-de-estilo
cp -r contrato-de-estilo/skills/contrato-de-estilo ~/.claude/skills/
```

Não precisa de `npm install`. Os scripts só pedem Node 18+:

- `playwright-core` e `axe-core` já vêm em `node_modules/` (13 MB, só o necessário).
- O navegador usado é o Chromium do Playwright, se existir; senão o Chrome ou o Edge da máquina; sem nenhum, ele baixa o Chromium sozinho na primeira execução.
- Se `node_modules/` for apagada, o script reinstala sozinho.

Reinicie o Claude Code. Use com `/contrato-de-estilo`.

## O que vem junto

- **Dois modos.** Rápido para ajustes (1 rodada, telas afetadas em 360 e 1440 px). Completo para tela nova ou redesign (loop até 8+, máximo 4 rodadas, com relatório de parada).
- **Rubrica** (`references/rubrica.md`) — âncoras 4/6/8/10 para cada critério, para a nota não ser chute.
- **Avaliador separado** (`references/avaliador.md`) — no modo completo, a nota vem de um subagente que só vê as imagens, o `check.json` e a rubrica.
- **`scripts/check.mjs`** — checagens automáticas antes da nota: axe-core (WCAG 2.1 AA), alvos de toque < 44 px, rolagem horizontal, texto cortado, foco visível via Tab e cor solta fora dos tokens. Cada falha limita a nota do critério a 6.
- **`scripts/shoot.mjs`** — captura páginas inteiras em 360/768/1440 px (`--label before|after`) e gera comparação lado a lado na mesma escala (`--compare`).

```bash
node ~/.claude/skills/contrato-de-estilo/scripts/check.mjs --url http://localhost:4321 --pages /,/contato --src src
node ~/.claude/skills/contrato-de-estilo/scripts/shoot.mjs --url http://localhost:4321 --label before
node ~/.claude/skills/contrato-de-estilo/scripts/shoot.mjs --compare out/before out/after
```

## Deixar como padrão de entrega

Adicione ao `~/.claude/CLAUDE.md`:

```markdown
## Contrato de estilo (padrão de entrega)

- Ao terminar qualquer tarefa que altere interface (tela, página, componente, estilo) em qualquer projeto, aplicar a skill `contrato-de-estilo` antes de declarar pronto.
- Rodar o loop de notas nas telas afetadas. Só entregar com todas as notas 8+, junto da tabela de notas e do antes/depois.
- Tarefas sem interface (backend, script, config) ficam de fora.
```

## Licenças

Skill: MIT. Dependências inclusas: `playwright-core` (Apache-2.0) e `axe-core` (MPL-2.0), com as licenças originais em `node_modules/`.

## Créditos

SKL Developers.
