# Algoritmo, duas notas e modelos experimentais

Integração fix-forward da branch `feat/afinidade-heitor`
(fork `otisrib64/off-meta-builds`, HEAD auditado `fb461e9`) sobre a `main`
atual — sem regredir apelidos únicos, regra itens+runas, criadores,
auth por código pessoal, Blob privado em lotes imutáveis nem o
export/import com token e dedupe por `event_id`. Auditoria completa e
números reproduzidos: relatório da Sol de 12/12/2026 sobre a branch.

## Duas notas separadas

| Nota | Quando | Escala | Evento |
|---|---|---|---|
| **Interesse OFF-META** | antes de jogar | inteiro 0–5 (5 = muito off-meta e interessante; 0 = totalmente META/nada interessante) | `kind: "interest"` (evento antigo sem `kind` = interesse, valores preservados) |
| **Diversão pós-jogo** | depois de jogar | 0,5–5 em meios pontos | `kind: "fun"`, `half_stars` inteiro 1–10 (canônico), `stars = half_stars/2`, tags/resultado/vitória opcionais |

- Séries independentes: revisão e tombstone (`stars`/`half_stars` null)
  de uma não apagam a outra. Nota 0 de interesse é válida e diferente
  de remover; diversão mínima é 0,5 (não existe diversão 0).
- UI: interesse acima, diversão abaixo ("depois de jogar") no detalhe;
  **Minhas notas** mostra as duas com contadores separados.
- API `/api/ratings`: aceita os dois `kind` com validação estrita
  (`ratings-core.js`); `GET` devolve `ratings` (interesse, compatível),
  `fun` e `counts {interest, fun}`. Export/import por token fazem
  round-trip idempotente dos dois kinds (dedupe por `event_id`, lote
  imutável no Blob privado).
- Muse continua o banco autoritativo; o site sincroniza pelo mesmo
  canal de eventos. Visitante sem código pessoal não escreve.

## Ranking padrão (não mudou)

Gabinete da Meta (objetivo) e Pra você/Me surpreenda no modelo
`current`: diferença da META, raridade da build/rota/campeão, pico
teórico rotulado como hipótese, efetividade com encolhimento e desconto
de amostra pequena/concentrada; elegibilidade = itens + runa principal
(inclui curadoria/@vinylol1/Mylon, score parcial rotulado sem
estatística). O pessoal aprende desvios do interesse (alvo/5), com
aversão a famílias parecidas com interesse 0–1 e exploração diversa
1 a cada 5. Vitória é tempero mínimo, nunca o objetivo.

## Pesos do piloto (experimental, opt-in)

Seletor no Gabinete (`#/ranking`, sessão apenas) e
`recommend_builds.weights` no MCP local: `current` (padrão — diferença
da META 39,5%, raridade da build 30%, raridade da rota 14,5%, pico 6%,
raridade do campeão 5%, efetividade 5%) ou `pilot` (diferença da META
44,5%, raridade da rota 9,5%, resto igual). Comparação offline no mesmo
conjunto de 3.291 builds elegíveis: rankings quase idênticos (Spearman
0,994), validação temporal igual nos dois e leitura neutra/levemente
negativa contra as notas — por isso o piloto é só comparação opt-in e
**não foi promovido** a padrão. Detalhes, método e quem subiu/caiu:
[PESOS-PILOTO.md](PESOS-PILOTO.md).

## Modelos experimentais (opt-in, comparação)

Seletor em Pra você/Me surpreenda (sessão apenas) e
`recommend_builds.model` no MCP local. Padrão continua `current`;
nenhum modelo novo é promovido automaticamente. Famílias já avaliadas
(interesse) saem do pool; incompletas com rota conhecida entram
**rotuladas** como pendentes, fora do ranking padrão. Motivos por termo
acompanham cada resultado; lacuna vira percentil neutro 0,5 e nenhum
score vira NaN.

- **`mechanical` — Afinidade mecânica:** média de desvios de interesse
  (alvo/5) por conceito, itens do núcleo, keystone, posição e campeão
  vs média histórica, encolhidos por `n/(n+8)`, 1 exemplo por família
  (campeão+rota+conceito+núcleo sem ordem+keystone); motivos = 2 maiores
  desvios. Não usa fonte.
- **`feed` — Feed do Heitor:** afinidade 38% (ponderada por `log(1+n)`,
  inclui fonte/camada), raridade `−log10(pick)` 22%, novidade (campeão
  nunca avaliado) 12%, diversidade 10%, exploração UCB por conceito 8%,
  completude 5%, vitória encolhida (prior 10/20) 5%, menos fadiga por
  campeão (meia-vida 20) e −0,10 se META; sinais via percentis no pool.
- **`feedNoPick` — Feed sem popularidade:** mesmo feed com a raridade
  neutralizada (percentil 0,5). É a hipótese a confirmar no piloto.

## Validação temporal reproduzida (fato medido)

Dados: fotografia das 371 notas de interesse/384 eventos (patch
16.24.1, branch de dados `dados/notas-algoritmo-2026-12-12`). Desenho:
ordem temporal por primeira criação, aquecimento 96, 4 blocos dev de
50, teste único de 75 famílias (54 com ≥4★), treino congelado no início
do bloco, famílias já vistas excluídas, sem médias futuras/nome/alvo
como atributo; NDCG@10 com ganho `2^estrelas−1`, P@5/P@4 e diversidade.

| Modelo | Dev NDCG@10 | Teste NDCG@10 | Teste P@4 |
|---|---:|---:|---:|
| current (padrão) | 0,681 | **0,781** | 1,0 |
| mechanical | 0,764 | 0,769 | — |
| feed (com pick) | 0,636 | 0,684 | — |
| feedNoPick (sem pick) | 0,740 | **0,806** | 0,8 |

Intervalos bootstrap pareados da diferença vs current são largos
(mechanical [−0,320; +0,248]; feed [−0,452; +0,185]) — nenhum modelo
novo é significativamente melhor. Ressalvas: sessão única de avaliação,
candidatos pré-selecionados pelo Heitor, só 18/75 do teste passariam a
elegibilidade de produção, várias variantes no mesmo teste (risco de
escolher por acaso), catálogo é fotografia única e não há histórico de
exposições. Decisão: manter o padrão, alternativas opcionais.

## Limites do pick rate como raridade

Fato medido na auditoria: dos 273 avaliados com estatística, 269 são
"ranqueadas globais" e 4 mineração sem região; fila/elo/cobertura
BR/denominador de família conjunta são desconhecidos e os denominadores
implícitos divergem dentro da mesma combinação (ex.: Aatrox Jungle,
núcleo 151–152 vs runas 254) — pick de núcleo/página é só proxy.
Correlações: win rate × interesse ≈ −0,08; uso × interesse +0,266 nas
estatísticas, mas ≈ 0 após centralizar por campeão+rota — penalizar
popularidade pode estar capturando composição de rotas. Por isso o
**feed com pick não é promovido**; antes de usar raridade de verdade é
preciso confirmar o contexto do Heitor (servidor/fila/elo/patch) e
registrar numerador/denominador/filtros por taxa, com ausente =
desconhecido.

## Piloto cego proposto (não executado)

30 famílias inéditas (15 ranking atual × 15 feed sem popularidade),
congelando catálogo/patch/perfil/parâmetros/seed; mesma elegibilidade,
dedupe com substituição registrada, intercalar aleatório ocultando
fonte/modelo/posição/score; registrar exposição/ordem/versão,
interesse 0–5, pulo e diversão pós-jogo opcional. Métrica principal:
fração 4–5★ por grupo + variedade. 30 valida a coleta; depois rodada
de 150 (25×6 grupos estratificados) com protocolo congelado.
Inconclusivo mantém o padrão.

## MCP local e perfil compartilhado

O serviço local (`npm start`, site em `127.0.0.1:8170`) e o MCP stdio
(`mcp.js`, guia em [MUSE.md](../MUSE.md)) leem/gravam o **mesmo
perfil SQLite** quando rodam com o mesmo usuário e `OFF_META_DIR`
(padrão `~/.off-meta/profile.sqlite`) — provado em bancada isolada na
auditoria: interesse gravado via MCP foi lido pelo site local e
diversão gravada via HTTP foi lida via MCP, com retry idempotente por
`event_id`. Ferramentas de nota: `set_interest`/`remove_interest`/
`list_interests` (interesse) e `set_rating`/`remove_rating`/
`list_ratings` (diversão, `half_stars` 1–10), revisões independentes
por tipo. O MCP local é ferramenta de bancada/piloto: a fonte
autoritativa continua o Muse, e o site publicado sincroniza pelo
Blob privado — nunca escrita direta no perfil real sem conferência.

## Fontes e dados

Biblioteca: OP.GG (estatísticas, amostra/win/pick com os limites
acima), Data Dragon (catálogo pt_BR), @vinylol1 (Instagram) e Mylon
(YouTube @mylonzete) com atribuição por build, curadoria com fonte.
Notas: fotografia de 371 interesses/384 eventos documentada na branch
de dados (`dados-notas/`, PR #2). Hipóteses rotuladas: pesos do feed,
raridade por pick, pico teórico e qualquer superioridade de modelo
novo. Nada é inventado: campo ausente fica desconhecido/pendente.

## Testes

`npm test` cobre, além da suíte anterior: `kind: "fun"` válido/inválido
(0, 11, meio ponto fora da grade, `stars` inconsistente), independência
interesse×diversão, tombstone de um kind sem apagar o outro,
import/export idempotente dos dois kinds, serviço local com as duas
séries e os quatro modelos respondendo, e modelos experimentais sem
NaN, distintos entre si e com incompletas rotuladas.
