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

Reinicie o Claude Code. Use com `/contrato-de-estilo`.

## Deixar como padrão de entrega

Adicione ao `~/.claude/CLAUDE.md`:

```markdown
## Contrato de estilo (padrão de entrega)

- Ao terminar qualquer tarefa que altere interface (tela, página, componente, estilo) em qualquer projeto, aplicar a skill `contrato-de-estilo` antes de declarar pronto.
- Rodar o loop de notas nas telas afetadas. Só entregar com todas as notas 8+, junto da tabela de notas e do antes/depois.
- Tarefas sem interface (backend, script, config) ficam de fora.
```

## Créditos

SKL Developers.
