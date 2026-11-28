# Segurança: como julgar uma suspeita

Método da revisão de segurança da Sentry (baseado no OWASP Cheat Sheet Series). Serve ao avaliador e a você antes de dar a nota de **segurança**.

## Regra de ouro

**Rastreie antes de acusar.** Uma suspeita do `check.mjs` é só um padrão de texto. Antes de virar problema, responda:

1. De onde vem esse valor? Siga o fluxo até a origem.
2. É configuração do servidor (settings, env, constante) ou entrada do usuário?
3. Existe validação, sanitização ou allowlist antes?
4. O framework já protege (escape automático, query parametrizada)?

Só acuse o que, depois disso, for explorável.

## Confiança

| Nível | Quando | O que fazer |
|---|---|---|
| **Alta** | Padrão vulnerável + entrada do atacante confirmada | Reportar, com gravidade |
| **Média** | Padrão vulnerável, origem da entrada incerta | Reportar como "precisa verificar" |
| **Baixa** | Teórico, boa prática, defesa em profundidade | **Não** reportar como problema |

## Quem controla o valor

| Atacante controla (investigar) | Servidor controla (normalmente seguro) |
|---|---|
| `request.GET/POST/args/json/body/form`, `req.query/params/body` | `settings.X`, `app.config['X']` |
| Cabeçalhos e cookies não assinados | `os.environ`, `process.env` |
| Segmentos de URL (`/users/<id>`) | Constantes no código |
| Arquivo enviado (conteúdo **e** nome) | URL interna vinda da configuração |
| Dado gravado por outro usuário | Sessão assinada |
| Mensagem de WebSocket, fila ou webhook | Configuração do framework |

O `check.mjs` marca `[entrada do usuario na linha]` quando a suspeita está na mesma linha de um `req.*`/`request.*`. Isso só prioriza a análise: não substitui o rastreio.

## Geralmente já protegido (não acusar sem motivo)

- Template com escape automático: Django `{{ v }}`, React `{v}`, Vue `{{ v }}`.
- ORM e query parametrizada: `filter(id=x)`, `cursor.execute("... %s", (x,))`.
- `innerHTML` com string constante, sem nada do usuário.

Acuse nesses casos: `|safe`, `mark_safe(entrada)`, `autoescape off`, `dangerouslySetInnerHTML={entrada}`, `v-html="entrada"` e `.raw()`/`.extra()` com interpolação.

## Sempre investigar

- Execução de código: `eval(entrada)`, `exec(entrada)`, `new Function`.
- Desserialização: `pickle.loads`, `yaml.load` sem `SafeLoader`, `unserialize`, `ObjectInputStream`.
- Comando: `shell=True` com entrada, `os.system(f"...")`, `child_process.exec(entrada)`.
- SQL montado com f-string, template string ou concatenação.
- Caminho de arquivo montado com entrada (path traversal).
- Requisição para URL vinda do usuário (SSRF).
- Segredo no código.

## Gravidade

| Gravidade | Impacto | Exemplos |
|---|---|---|
| **Crítica** | Exploração direta, impacto grave, sem login | RCE, SQL injection lendo dados, bypass de login, segredo no código |
| **Alta** | Explorável com condições, impacto grande | XSS armazenado, SSRF para metadados, IDOR em dado sensível |
| **Média** | Condições específicas, impacto moderado | XSS refletido, CSRF em ação que muda estado, path traversal |
| **Baixa** | Defesa em profundidade | Cabeçalho faltando, erro verboso, algoritmo fraco fora do crítico |

## Não acusar

- Arquivo de teste, código morto ou comentado, docstring.
- Padrão que usa constante ou configuração do servidor.
- Caminho que exige login: anote o requisito em vez de acusar como aberto.
