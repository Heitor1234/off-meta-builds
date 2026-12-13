# Avaliações (interesse + diversão) — arquitetura e sincronização

O **Muse é o banco autoritativo** das notas. O site na Vercel é uma origem
de eventos: grava lotes imutáveis num **Vercel Blob privado** e a Sol funde
os eventos no Muse deduplicando por `event_id` (UUID). Estrelas são
**inteiras de 0 a 5** ("Quão off-meta e interessante é essa build?":
5 = muito off-meta e interessante; 0 = totalmente META ou nada
interessante), em builds META e OFF-META, com tags e resultado opcionais
e secundários. **Nota 0 é válida**, diferente de sem nota (ausência de
voto) e de remover a nota (`stars: null`, tombstone). Cada evento guarda
`half_stars = stars*2` (0–10) como derivado. O banco rotulado é a base
para achar o padrão que se repete no algoritmo pessoal: alvo
normalizado `stars/5`, afinidade com notas 4–5 e aversão a famílias
parecidas com notas 0–1 (nota 2 não bane a família).

Segunda nota separada: **diversão pós-jogo** (`kind: "fun"`,
`half_stars` inteiro 1–10 = 0,5–5,0 em meios pontos, `stars =
half_stars/2`), com tags/resultado/vitória opcionais e revisão/tombstone
independentes do interesse. Evento antigo sem `kind` é interesse.
Semântica completa, modelos e validação: [ALGORITMO.md](ALGORITMO.md).

## Armazenamento (Blob privado, lotes append-only)

- Cada flush grava **um** objeto imutável:
  `ratings/batches/<timestamp>-<batch_id>.json`, com `access: "private"` e
  `allowOverwrite: false`. Retry do mesmo lote (mesmo `batch_id` + mesmos
  eventos) cai no mesmo pathname, o Blob recusa a sobrescrita e a API
  responde sucesso idempotente (`duplicates`).
- **Não há `state.json` atualizado a cada voto.** O estado atual é derivado
  lendo os lotes (`list` + `get`, operações simples), com cache em memória
  da função: só lotes novos são baixados. Derivação: dedupe por
  `event_id`, voto atual = maior `client_ts` (desempate por `event_id`),
  remoção = tombstone (evento antigo não ressuscita a nota).
- Cota Hobby (2 mil operações avançadas/mês): escrita é a operação cara, por
  isso o front **acumula o outbox e faz flush em lote** — ao acumular 20
  votos, após 20s de inatividade, ou ao sair da página
  (`pagehide`/`visibilitychange`, com `keepalive`). Avaliar as 4.163 builds
  gera no máximo ~208 lotes por essa regra, folgado na cota. Leituras
  (`list`/`get`) são operações simples e ainda usam o cache da instância.
- Fechar a aba não perde voto: o outbox fica em `localStorage` com
  `event_id` fixo por intenção e `batch_id` persistido do lote pendente.

## API (`api/`, `Cache-Control: no-store`)

| Rota | Auth | O que faz |
|---|---|---|
| `POST /api/auth` `{code}` | código pessoal | Cookie de sessão `HttpOnly` assinado (180 dias, uma vez por aparelho) |
| `POST /api/auth` `{action:"logout"}` | — | Limpa o cookie |
| `GET /api/auth` | cookie | `{authenticated, locked}` |
| `GET /api/ratings` | sessão | `{ratings: {build_id: interesse atual}, fun: {build_id: diversão atual}, count, counts: {interest, fun}, cursor}` |
| `POST /api/ratings` `{batch_id, events}` | sessão | Grava um lote; retorna `accepted`/`duplicates`/`rejected` |
| `GET /api/ratings/export?since=<cursor>` | Bearer token de sync | Eventos dos lotes depois do cursor + `next_cursor` |
| `POST /api/ratings/import` `{batch_id?, events}` | Bearer token de sync | Grava lote vindo do Muse (`origin` preservada) |

Validação no servidor (`ratings-core.js`, compartilhado com o front):
`kind` `interest` (padrão) com `stars` inteiro 0–5 ou `null` (remoção;
0 é nota válida), ou `kind` `fun` com `half_stars` inteiro 1–10 ou
`null` e `stars` consistente (`half_stars/2`), tags só da allowlist, `win`
booleano/`null` consistente com `outcome`, `event_id` UUID, `build_id`
bem-formado, `client_ts` são, snapshot obrigatório no `set` (com itens,
runas, feitiços, fonte/criador, categoria, patch e fingerprint do
conteúdo), lote ≤ 100 eventos e payload ≤ 512 KB.

## Env vars (só em Production; nunca no repo)

| Nome | Formato |
|---|---|
| `BLOB_READ_WRITE_TOKEN` | Criada pela Vercel ao conectar a store privada ao projeto (o SDK `@vercel/blob` lê esse nome por padrão). Alternativa OIDC: `BLOB_STORE_ID`. |
| `RATINGS_CODE_HASH` | SHA-256 **hex** do código pessoal |
| `RATINGS_SYNC_TOKEN_HASH` | SHA-256 **hex** do token de sync |
| `RATINGS_SESSION_SECRET` | Segredo aleatório hex para assinar o cookie |

Comparação de código/token é constant-time sobre os hashes. Sem env/Blob
(preview, por exemplo) a API responde **503 `{error:"locked"}`** e nada é
escrito. Rate-limit de auth: 5 falhas/IP/15min **em memória da instância**,
sem gastar escrita no Blob a cada tentativa; com código pessoal longo é
aceitável, mas não barra por completo um atacante distribuído entre
instâncias frias.

## Sincronização Muse ⇄ Vercel

1. **Site → Muse:** a Sol chama `GET /api/ratings/export?since=<cursor>`
   com o token de sync, importa os eventos no Muse deduplicando por
   `event_id` e guarda o `next_cursor` (nome do último lote lido).
2. **Muse → site:** a Sol chama `POST /api/ratings/import` com os eventos
   novos do Muse (lote novo, `origin: "muse"`). Reenviar o mesmo lote é
   idempotente; `event_id` repetido entre lotes é deduplicado na leitura.
3. Conflito na mesma build e no mesmo `kind` resolve igual nos dois
   lados: maior `client_ts`, desempate por `event_id`. Remoção viaja
   como tombstone do próprio kind, sem apagar a outra nota.

## Revogação

- **Código pessoal vazou / trocar:** gerar novo código, atualizar
  `RATINGS_CODE_HASH` em Production e redeployar. Sessões já abertas
  continuam válidas até expirar — para derrubar todas, rotacione também
  `RATINGS_SESSION_SECRET` (invalida todos os cookies; cada aparelho digita
  o código de novo).
- **Token de sync vazou:** gerar novo token e atualizar
  `RATINGS_SYNC_TOKEN_HASH`.
- **Blob:** desconectar/rotacionar a store no painel da Vercel invalida o
  `BLOB_READ_WRITE_TOKEN`; sem ele a API volta a responder 503 locked e os
  votos ficam no outbox dos aparelhos até a reconexão.

## Testes

`npm test` cobre a lógica de lotes/derivação/idempotência com mock do Blob
(`ratings.test.js`), validação de eventos, auth e o 503 locked. Não há
teste contra Blob real neste repo (sem credenciais); o caminho é: conectar
a store privada ao projeto, setar as env vars em Production, deployar e
avaliar uma build no site conferindo o lote em `ratings/batches/`.
