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

## OWASP API Security Top 10 (2023): o que o `probe.mjs` mede e o que fica com você

APIs falham por **autorização**, mais que por injeção. As sondas do probe provam o comportamento da API rodando; o resto é leitura do código.

| Risco | Medido pelo probe | Como provar / o que ler no código |
|---|---|---|
| **API1 BOLA/IDOR** (objeto de outro usuário) | com `--header-b` (token de **outro** usuário), rota com id no caminho que devolve **o mesmo corpo** = `outra-identidade-le-o-mesmo-objeto` (teto em segurança) | o handler compara o dono do objeto com o usuário da sessão? Prova real: token do usuário B lendo o pedido do usuário A |
| **API2 autenticação quebrada** | com `--header`, rota que responde 2xx **com o mesmo formato sem o cabeçalho** = `responde-sem-autenticacao` (teto) | middleware de auth cobre todas as rotas? token expirado/forjado é recusado? |
| **API3 propriedade do objeto** (dado demais / mass assignment) | — | resposta devolve campo interno (hash de senha, `role`, `is_admin`)? `PATCH` aceita `role` vindo do corpo? |
| **API4 consumo sem limite** | `bench.mjs` registra em `observacoes` rota que aguentou carga sem nenhum 429 | limite por IP/token, tamanho máximo de corpo e de página, timeout |
| **API5 função de admin** | — | rota `/admin/*` checa papel, não só login? |
| **API7 SSRF** | — | `fetch(url_do_usuario)`: allowlist de host, bloquear IP interno/metadados (169.254.169.254) |
| **API8 configuração** | `stack-trace-na-resposta` (teto em segurança e tratamento de erros), `cabecalho-revela-tecnologia` (`X-Powered-By`, versão no `Server`), `sem-x-content-type-options`, `rota-inexistente-nao-da-404` | CORS `*` com credenciais, modo debug ligado, mensagem de erro com detalhe interno |
| **API9 inventário** | — | rota antiga/de teste ainda no ar (`/v1`, `/debug`, `/test`) |
| **API10 consumo de API de terceiros** | — | resposta de terceiro validada e com timeout? |

Sem `--header`, autenticação **não foi testada**; sem `--header-b`, BOLA **não foi testado**. Isso vai para `Não coberto`, nunca como "passou".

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
