# Rubrica da banca-selo · backend

Âncoras para dar nota sem chute. Use a âncora mais alta que o código cumpre **por inteiro**. Se cumpre o 8 e só parte do 10, a nota é 8 ou 9.
Os tetos do `check.mjs` e do `probe.mjs --compare` vêm antes de tudo: critério com falha automática não passa de 6.

## Correção
- **4** — Não faz o que foi pedido em pelo menos um caso comum, ou os testes falham.
- **6** — Faz o caminho feliz, mas sem teste que prove, ou com caso de borda óbvio quebrado (lista vazia, valor nulo, limite), ou menos de 50% dos mutantes do código alterado são pegos (`mutate.mjs`).
- **8** — Faz o pedido; testes cobrem o caminho feliz e os casos de borda principais; bug corrigido tem teste que falhava antes; 50–79% dos mutantes pegos.
- **10** — Os testes descrevem o comportamento como especificação (dá pra entender a regra de negócio só lendo os testes) e pegam 80%+ dos mutantes do código alterado.

## Contrato
- **4** — Quebra quem já usa (campo removido, tipo mudou, rota renomeada) sem pedido, ou aceita entrada sem validar, ou responde 200 com `error` no corpo.
- **6** — Compatível, mas a validação é parcial ou os erros saem cada um num formato.
- **8** — Compatível com o antes; entrada validada na borda com schema; erros num formato só, com status HTTP certo (400/401/403/404/409/422/5xx); um casing só nos campos (`created_at` e `createdAt` na mesma API é defeito).
- **10** — Contrato documentado (OpenAPI, tipos exportados ou exemplos) e testado; mudança futura incompatível seria pega por teste.

## Tratamento de erros
- **4** — Erro engolido (`catch` vazio), stack trace vazando pro cliente, ou falha de dependência derruba o processo.
- **6** — Erros tratados, mas sem timeout em chamada externa ou com retry sem limite.
- **8** — Todo caminho infeliz da operação tem resposta definida; chamada externa com timeout; retry só em idempotente, com limite.
- **10** — Falha parcial deixa o sistema consistente (rollback, compensação ou fila de reprocesso) e o erro diz ao cliente o que fazer.

## Segurança
- **4** — Segredo no código, SQL/comando montado com entrada do usuário, ou rota sensível sem checagem de permissão.
- **6** — Sem falha óbvia, mas com algo aberto demais: CORS `*`, mensagem de erro detalhada, dependência vulnerável média.
- **8** — Segredos só por ambiente; tudo parametrizado; autorização checada no servidor em cada rota que precisa; audit limpo; nenhuma suspeita de segurança com entrada do usuário confirmada (`references/seguranca.md`).
- **10** — Também limita abuso (rate limit, tamanho máximo de corpo) e registra tentativas negadas sem logar dado sensível.

## Dados (pular se a tarefa não mexeu em dados)
- **4** — Várias escritas sem transação, migração sem volta ou que apaga dado em uso.
- **6** — Transação e migração ok, mas consulta sem índice no que é filtrado, ou N+1 num laço.
- **8** — Transação onde precisa; índice no que é consultado; migração reversível e testada; operação repetida não duplica.
- **10** — Migração roda sem downtime (expandir → migrar → contrair) e há constraint no banco garantindo a regra, não só no código.

## Observabilidade
- **4** — `print`/`console.log` solto, ou erro sem log nenhum.
- **6** — Usa logger, mas sem contexto (qual usuário, qual requisição, qual entrada) ou loga dado sensível.
- **8** — Log estruturado nos pontos de decisão e de erro, com id de requisição/contexto; nenhum segredo ou dado pessoal no log.
- **10** — Dá pra responder "por que essa requisição falhou?" só pelo log, e há métrica ou health check para o que importa.

## Desempenho (medido pelo `bench.mjs`)
A nota medida do `bench.mjs` é o **teto**; o código só pode puxar pra baixo. Sem bench, a nota sai do código e é marcada "não medida".
"Degrada Nx sob carga" só pesa quando o p95 sob carga também passa do orçamento: 3 → 25 ms é 8×, mas está folgado em 200 ms e conta como 10.
- **4** — p95 em c=1 acima de 5× o orçamento (padrão 200 ms), ou p95 sob carga 6×+ o de c=1; ou consulta em laço / tudo carregado na memória a cada requisição.
- **6** — p95 entre 1× e 2× o orçamento, ou degrada 3–6× sob concorrência; trabalho repetido evidente (mesmo arquivo/consulta lido duas vezes, lista sem paginação).
- **8** — p95 dentro do orçamento e degrada no máximo 3× com c=10; sem regressão além do ruído no `--compare`; nada pesado no caminho da requisição.
- **10** — p95 em metade do orçamento e no máximo 1,5× sob carga; custo previsível com crescimento de dados (limites explícitos, cache com invalidação e janela de validade declarados).

## Conectividade e recursos (medido pelo `bench.mjs`)
Mesma regra: nota medida é teto. Sem PID do servidor, o máximo é 8 (recursos não medidos).
- **4** — Mais de 1% das requisições falham sob carga (reset, recusa, 5xx, 429), ou memória cresce sem voltar depois da carga.
- **6** — Timeouts sob carga; ou cada requisição abre conexão nova (sem keep-alive, HTTP/1.0, `Connection: close`); ou handles/threads crescem sem voltar; ou memória acima do orçamento (padrão 512 MB).
- **8** — Zero erro até c=10; conexões reusadas em 50%+; resposta textual > 1 KB sem compressão é aceitável; recursos estáveis.
- **10** — Keep-alive em 90%+, compressão nas respostas grandes, memória/threads/handles voltam ao repouso, e toda chamada de saída (banco, HTTP, subprocesso) usa pool ou cliente reaproveitado, com timeout.

## Saída no console (medido pelo `bench.mjs --log`)
O que o servidor escreve no terminal sob carga tem que ser limpo e objetivo: quem olha precisa achar o erro, não rolar ruído. Nota medida é teto. Sem `--log`, "não medido".
- **4** — Segredo, token ou dado pessoal no log; ou stack trace em mais de 1% das requisições.
- **6** — Stack trace aparecendo com requisições que deram certo; ou mais de 1 linha de aplicação por requisição (`print` em todo request); ou a mesma linha repetida dezenas de vezes.
- **8** — Uma linha por requisição no máximo (log de acesso aceitável); sem trace nem repetição; pode faltar data/hora e nível em parte das linhas ou haver linha gigante.
- **10** — Quieto sob carga (< 0,1 linha por requisição, log de acesso em arquivo ou em DEBUG); toda linha com data/hora e nível (INFO/WARN/ERROR); erro em uma linha com contexto, trace completo só no arquivo de log.

## Manutenção
- **4** — Função gigante, lógica duplicada, nomes que não dizem nada ou tipos desligados (`any`, `type: ignore`) para passar.
- **6** — Legível, mas com duplicação ou mistura de camadas (regra de negócio dentro do handler HTTP, SQL espalhado).
- **8** — Lint e tipos limpos; uma responsabilidade por função; regra de negócio separada do transporte; nomes claros; nenhum cheiro abaixo sem motivo.
- **10** — Um dev novo acha onde mexer em menos de 5 minutos; mudança na regra toca um lugar só.

Cheiros a procurar no diff (Fowler, *Refactoring* cap. 3; sempre julgamento, nunca violação automática; padrão documentado do repo vence): nome misterioso, código duplicado, inveja de recurso (função que mexe mais nos dados de outro objeto), aglomerado de dados (os mesmos parâmetros sempre juntos), obsessão por primitivo, switch repetido, cirurgia de espingarda (uma mudança espalhada em muitos arquivos), generalidade especulativa (abstração que o pedido não tem), intermediário inútil.

## Pedido x entregue (não é nota; vai no relatório do avaliador)
- O que foi pedido e falta ou está pela metade.
- O que entrou sem ter sido pedido (escopo extra).
- O que parece feito mas está errado.
