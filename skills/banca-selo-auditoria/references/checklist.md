# Checklist universal de auditoria e verificação anti-falso-positivo

Síntese prática dos métodos da **Trail of Bits** (`fp-check`, `sharp-edges`, `differential-review`, `supply-chain-risk-auditor`), **Sentry/OWASP** e **arquitetura modular**.

## 1. Protocolo `fp-check` (antes de acusar qualquer suspeita)

Padrão de texto em `audit.json` é apenas um alerta. Antes de marcar como problema real:

1. **Enuncie a hipótese em 1 frase:** "Em `arquivo:linha`, um atacante/caller controla `X` que chega ao sink `Y` causando `Z`."
2. **Rastreie a origem (`source → sink`):**
   - Vem de entrada externa (`req`, `request`, `argv`, arquivo enviado, webhook, query, cabeçalho, registro de outro usuário)? → **Investigar.**
   - Vem de `env`, `settings`, constante literal, ou build interno? → **Normalmente seguro (Falso Positivo).**
3. **Cheque proteções no caminho:** validação de schema, allowlist, sanitização, ORM parametrizado, escape automático de template (React `{v}`, Vue `{{v}}`, Jinja/Django autoescape).
4. **Avalie o modelo de ameaça:** rota exige autenticação/admin? Ferramenta local de CLI vs API pública?
5. **Veredito:**
   - **Alta confiança (VERDADEIRO POSITIVO):** padrão vulnerável + origem controlável + sem proteção no caminho.
   - **Média confiança (PRECISA VERIFICAR):** padrão perigoso, mas origem depende de outro módulo não comprovado.
   - **Baixa confiança / protegido (FALSO POSITIVO):** descarte e registre o motivo em 1 frase (não polua o relatório).

## 2. Sharp Edges ("armadilhas de design")

Mesmo sem bug direto de injeção, procure configurações ou APIs onde o caminho fácil leva ao erro:

- **Defaults inseguros:** `verify=False`, `rejectUnauthorized: false`, `InsecureSkipVerify: true`, `allow_origins=["*"]` com credenciais, flags `bypass_auth` / `debug=True` ligadas por padrão.
- **Valores mágicos perigosos:** `timeout=0` (infinito?), `ttl=-1` (nunca expira?), `max_attempts=0`, senha/chave vazia aceita como "pular verificação".
- **Falhas silenciosas:** `catch (e) {}` / `except: pass` em operação de auth, gravação ou pagamento; função de verificação que retorna `True` quando falta chave.
- **Criptografia/comparação:** escolha dinâmica de algoritmo (JWT `alg: none`), `MD5`/`SHA1`/`Math.random()` para token/senha, comparação com `==` em HMAC/segredo (use `timingSafeEqual` / `hmac.compare_digest`).

## 3. Infraestrutura, CI/CD e Higiene de Agentes

- **Dockerfile / Compose:** container rodando como `root` (sem `USER`), imagem base com tag `:latest` em produção, `curl ... | sh` durante o build, segredo em `ENV` ou `ARG`.
- **GitHub Actions (`.github/workflows/`):** trigger `pull_request_target` fazendo checkout do código do PR (risco de RCE com secrets), `${{ github.event.* }}` interpolado direto dentro de `run:` (command injection), actions externas em `@main`/`@master` sem SHA/tag fixa.
- **Configurações de agentes / MCP (`CLAUDE.md`, `.claude/`, `.gemini/`):** tokens reais em configs versionadas (`settings.local.json` no git!), allowlists globais `["*"]`, flags `--dangerously-skip-permissions` em scripts compartilhados, links internos quebrados na documentação.

## 4. Arquitetura e Hotspots

Sinais objetivos trazidos por `arch.mjs`:

- **Ciclos de importação:** dois ou mais arquivos importando um ao outro geram acoplamento difícil de testar.
- **Hotspots (`churn × tamanho × fixes`):** arquivos que mudam sempre e têm histórico de bugs merecem cobertura de teste alta e módulos bem isolados.
- **Raio de explosão (fan-in alto):** módulo importado por 15+ arquivos exige cuidado redobrado em mudanças (contrato estável e testes fortes).
- **Módulos rasos / God files:** arquivos `> 800` linhas misturando transporte HTTP, regra de negócio e acesso a dados.
- **Duplicação entre arquivos:** blocos repetidos em 3+ lugares pedem extração para um helper único.
- **Arquivos órfãos:** código morto que ninguém importa e não é ponto de entrada/página/teste.

## 5. Segredo achado: o que fazer (e como verificar)

- **No arquivo atual:** confirme que não é exemplo (`PLACEHOLDER`) nem leitura de variável de ambiente. Real = **P0**: tirar do código, mover para variável de ambiente/cofre e **revogar** a credencial no provedor.
- **Só no histórico do git** (`segredosHistorico`): apagar do arquivo não resolve; o valor continua em todo clone. Revogar a credencial é obrigatório; reescrever o histórico (`git filter-repo`) é opcional e exige combinar com quem tem clone.
- **Em arquivo de teste:** costuma ser dado falso. Vira suspeita (`segredo-no-historico-de-teste`); confirme se o formato é de credencial ativa antes de descartar.
- **Fora do `.gitignore`** (`.env`, `*.pem`, `token.json`...): o conteúdo não é lido; o risco é o próximo `git add .`. Adicionar ao `.gitignore` e conferir com `git check-ignore -v <arquivo>`.

## 6. Detectores novos: como fazer o fp-check

| Suspeita | Verdadeiro positivo quando | Falso positivo quando |
|---|---|---|
| `log-de-segredo` | o valor de senha/token vai para o log (`logger.info(password)`) | só o **nome** do campo aparece numa mensagem fixa |
| `jwt-sem-verificar` | `jwt.decode(token)` é usado para decidir acesso | só lê o payload para exibir, e a verificação acontece antes, em outro ponto |
| `aleatorio-inseguro` | `Math.random`/`random` gera token, senha, OTP, salt ou nonce | gera id visual, cor ou amostragem (use `crypto.randomUUID`/`secrets` mesmo assim, se for barato) |
| `gha-permissoes-amplas` | o workflow publica, comenta ou usa segredos sem bloco `permissions:` | o repositório já define permissão padrão somente leitura (confira em Settings → Actions) |
| `docker-segredo-em-env` | `ENV TOKEN=valor` fixo: fica gravado nas camadas da imagem | o valor é um nome de variável/placeholder trocado no deploy |
| `grafoNaoCoberto` | — (não é achado) | registre em `Não coberto`: ciclos e fan-in dessa linguagem não foram medidos |
