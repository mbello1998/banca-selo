# Rubrica da banca-selo · auditoria

Âncoras para dar nota sem chute em qualquer linguagem ou tipo de projeto. Use a âncora mais alta que a base cumpre **por inteiro**. Se cumpre o 8 e só parte do 10, a nota é 8 ou 9.
Os tetos automáticos (`out/audit.json`) vêm antes de tudo: critério com teto ativo nunca passa de 6.

## Segurança
- **4** — Segredo no código/histórico recente, arquivo sensível (`.env`, chave) fora do `.gitignore`, ou vulnerabilidade explorável confirmada (injeção, bypass de auth, RCE, path traversal).
- **6** — Sem falha explorável confirmada, mas com superfície aberta ou sharp edge grave: TLS desligado, CORS `*`, dependência alta/crítica, `eval`/`shell=True` sem revisão ou CI/Docker rodando como root com `:latest`.
- **8** — Segredos fora do código e protegidos; zero suspeita de alta confiança confirmada (`checklist.md`); dependências sem vulnerabilidade alta/crítica; configurações seguras por padrão.
- **10** — Também limita abuso (validação na borda, timeouts explícitos, menor privilégio em CI/Docker/agentes) e todas as fronteiras de confiança estão documentadas ou testadas.

## Supply chain (dependências)
- **4** — Vulnerabilidade crítica ativa ou dependência apontando para origem não confiável (`http://`, branch mutável sem hash) ou script de install suspeito sem justificativa.
- **6** — Tem manifesto (`package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml`) sem lockfile, ou versões soltas (`*`, `latest`), ou audit de dependências não verificado/falhando.
- **8** — Lockfile presente e consistente; versões travadas/faixas seguras; audit limpo (ou sem vulnerabilidade alta/crítica); scripts de instalação conhecidos e aceitos.
- **10** — Também sem dependências duplicadas/abandonadas nos pacotes críticos e com atualização/auditoria automatizada no CI.

## Arquitetura
- **4** — Ciclos de dependência ativos entre módulos principais, código altamente acoplado (arquivos > 1000 linhas concentrando tudo) ou duplicação espalhada.
- **6** — Funciona, mas com módulos rasos, fan-out excessivo, arquivos grandes ou deriva de convenção (`camelCase` x `snake_case`) atrapalhando manutenção.
- **8** — Zero ciclos; separação clara entre entrada, domínio e infraestrutura; duplicação contida; módulos coesos com fronteiras legíveis.
- **10** — Base navegável em minutos: hotspots estáveis e testados, raio de explosão controlado, diagramas/contratos batem com o código real.

## Confiabilidade
- **4** — Testes falhando, sem tratamento de erro (`catch` vazio em fluxo crítico), ou falhas derrubam o processo sem recuperação.
- **6** — Testes passam no caminho feliz, mas sem cobertura nas bordas/hotspots, ou faltam timeouts em chamadas externas/subprocessos.
- **8** — Testes, tipos e lint (quando aplicáveis à stack) passam; erros tratados com contexto; chamadas externas e I/O com timeout e falha segura.
- **10** — Também cobre casos de borda e regressões nos módulos de maior risco (hotspots) e mantém invariantes sob concorrência ou reexecução.

## Manutenção
- **4** — Marcadores de conflito, código morto/órfão acumulado, funções gigantes, tipos desligados (`any`/`type: ignore`) ou lógica duplicada em massa.
- **6** — Legível na maior parte, mas com sobras de debug, `TODO`s antigos em caminhos quentes ou mistura de responsabilidades.
- **8** — Código limpo, sem sobras de debug nem conflitos, funções focadas, nomes consistentes com o domínio.
- **10** — Mudança em regra de negócio toca um lugar só; zero código órfão; qualquer dev entende o módulo sem caçar contexto em 10 arquivos.

## Observabilidade
- **4** — Loga segredo/dado pessoal, engole erro sem registro, ou depende de `print`/`console.log` solto em produção.
- **6** — Registra erros, mas sem contexto estruturado (operação, ID, causa) ou mistura saída de debug com log operacional.
- **8** — Logger consistente nos pontos de decisão e falha, com contexto útil e sem dados sensíveis.
- **10** — Dá para diagnosticar falha de ponta a ponta só pelos logs/telemetria e há verificação de saúde (`healthcheck`) onde cabe.

## Higiene do repositório
- **4** — Credenciais, dumps, `node_modules` não vendorizado ou arquivos gerados comprometendo o repo; documentação enganosa ou quebrada.
- **6** — `.gitignore` incompleto, links internos quebrados na documentação, ou instruções de setup que não batem com o projeto real.
- **8** — `.gitignore` limpo, documentação (`README.md`, `CLAUDE.md`/`AGENTS.md`) alinhada ao código, zero link quebrado, zero lixo versionado.
- **10** — Onboarding completo e reproduzível: comandos de setup, teste e build documentados e conferidos.

## Cobertura de verificação
Regra fixa: **ausência de verificação não é laudo limpo**.
- **4** — Nenhum teste automatizado configurado em projeto com lógica executável, ou ferramentas básicas ausentes sem alternativa.
- **6** — Há testes, mas sem verificação de tipos/lint/audit quando a stack oferece, ou partes críticas (auth, dados, infra) sem nenhum teste.
- **8** — Testes, checagem estática e auditoria de dependências cobrem os caminhos principais; lacunas restantes estão declaradas em `Não coberto`.
- **10** — CI reproduz as mesmas checagens localmente e no repositório, cobrindo regressões, contratos e segurança.
