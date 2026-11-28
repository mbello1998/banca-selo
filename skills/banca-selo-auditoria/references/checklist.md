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
