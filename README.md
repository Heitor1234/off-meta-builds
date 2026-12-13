# OFF-Meta Builds

Biblioteca interativa de builds **META** e **OFF-META** de League of Legends: todos os campeões, as 5 rotas (TOP, JUNGLE, MID, ADC, SUPORTE), itens, páginas de runas e selos de efetividade — incluindo builds improváveis com aviso de chance baixa, sem descartá-las.

## Referências obrigatórias

- **@vinylol1** (Instagram) — builds exóticas nomeadas, com lista exclusiva na biblioteca.
- **Mylon** (YouTube @mylonzete) — builds exóticas do canal, com lista exclusiva na biblioteca.

As listas exclusivas têm busca instantânea por campeão; sem build do campeão, o aviso é: "Não precisa trollar tanto assim também, dê uma olhada nas outras opções de campeões kkkkk".

## Regra obrigatória

Toda build, de qualquer fonte, mostra **todos os itens + a página de runas** no detalhe (não escondidos atrás de expansão). Com itens + runa principal a build está **disponível** para uso; sem itens ou sem runa principal fica marcada **pendente/incompleta**. A ordem de compra é bônus: quando não detectada, a build indica "Ordem de compra não identificada" e continua disponível para uso. Nada é inventado: campo não confirmado fica marcado como provável/não confirmado.

## Nomes das builds

Cada build de cada campeão tem **nome diferente**: apelido único na biblioteca inteira (4.163 builds, 4.163 apelidos), curto, criativo e personalizado pela identidade do campeão combinada ao conceito, item central, keystone e rota daquela build — nada de repetir o mesmo conceito/nome em builds diferentes. Nomes originais de criador (@vinylol1/Mylon) são preservados quando únicos e diferenciados por aparição quando repetidos entre rotas. Build nova de qualquer varredura já nasce com apelido único.

## Dados e algoritmo

A fotografia documentada do banco de notas (dataset para a equação/feed de recomendação) vive na branch `dados/notas-algoritmo-2026-12-12`, pasta `dados-notas/`, aberta no PR #2 sem merge para documentar e tratar os dados. As duas notas (interesse × diversão pós-jogo), os modelos experimentais opt-in, a validação temporal e o piloto cego estão documentados em [docs/ALGORITMO.md](docs/ALGORITMO.md).

## Atualização

Varreduras diárias às 14h e às 23h30 (America/Sao_Paulo): patch novo, estatísticas, publicações novas do @vinylol1, vídeos novos do Mylon e a fila de builds pendentes de itens/runas. As varreduras oficiais rodam fora deste repositório — nenhum script aqui agenda coleta própria.

## Gabinete da Meta e avaliações

- **Gabinete da Meta** (`#/ranking`): ranking nosso das builds OFF-Meta mais fora da curva (diferença da META, raridade da build/rota/campeão, efetividade com encolhimento por amostra e pico teórico como hipótese rotulada). É score do Gabinete, não estatística do jogo. Builds de curadoria, @vinylol1 e Mylon entram com itens + runa principal; sem estatística, o score é **parcial e rotulado**, nunca inventado. Amostras minúsculas são penalizadas com força. O seletor de pesos oferece os **pesos atuais (padrão)** e os **pesos do piloto (experimental, opt-in)** — diferença da META 39,5% → 44,5%, raridade da rota 14,5% → 9,5%; na comparação offline com 3.291 builds os rankings foram quase idênticos (Spearman 0,994), a validação temporal empatou e o resultado foi neutro/levemente negativo, então o piloto **não foi promovido** a padrão: [docs/PESOS-PILOTO.md](docs/PESOS-PILOTO.md).
- **Duas notas separadas** em toda build META e OFF-META: **interesse OFF-META** 0–5 inteiro antes de jogar ("Quão off-meta e interessante é essa build?": 5 = muito; 0 = totalmente META/nada interessante; 0 é válido e diferente de remover) e **diversão pós-jogo** 0,5–5 em meios pontos depois de jogar (`kind: "fun"`, `half_stars` 1–10), com tags/resultado/vitória opcionais que salvam de verdade. Revisão e remoção são independentes por nota; favoritos são separados. Detalhes em [docs/ALGORITMO.md](docs/ALGORITMO.md).
- **Pra você** (`#/voce`) e **Parecidas com as que amei** (`#/amei`): ranking pessoal padrão aprendido do interesse; build já avaliada não volta como novidade. Modelos experimentais opt-in (Afinidade mecânica, Feed, Feed sem popularidade) ficam no seletor de Pra você/Me surpreenda, rotulados e sem promover nada automaticamente. **Minhas notas** (`#/notas`) mostra as duas notas com contadores separados, a lista e a exportação JSON.
- O banco autoritativo das notas é o espaço Muse. No site da Vercel, os votos vão para um **Vercel Blob privado** em lotes imutáveis, protegidos por código pessoal, e sincronizam com o Muse por `event_id` idempotente. Arquitetura, env vars, cota e revogação: [docs/RATINGS.md](docs/RATINGS.md).

## Hospedagem

Site estático na raiz do repositório (`index.html`, `app.js`, `styles.css`, `data/`) + funções em `api/` para as avaliações, pronto para a Vercel sem build step. O `data.json`/`data/` são gerados por `scripts/build_data.py` a partir da exportação integral da biblioteca do espaço Muse. `package.json` existe para as dependências das funções `/api` (`@vercel/blob`) e do serviço local; ele não quebra o deploy estático.

## Rodar localmente (perfil SQLite + MCP)

Testado com Node 22+ e Python 3. O Node pode emitir o aviso experimental do SQLite.

```sh
npm ci
npm test
npm start
```

Abra http://127.0.0.1:8170/. Na origem local, as notas ficam no SQLite em `~/.off-meta/profile.sqlite` (defina `OFF_META_DIR` para outro diretório privado) e o fluxo é o mesmo do site: interesse inteiro 0–5 e diversão pós-jogo 0,5–5 em meios pontos, no mesmo perfil SQLite do MCP local. Para conectar o agente via MCP local, siga [MUSE.md](MUSE.md). A demo (`npm run demo`, com Google Chrome instalado) testa site + MCP juntos num perfil descartável e regrava as capturas em `docs/capturas`.

Importação/restauração de snapshot de dados: `npm run ingest -- --source /pasta/publicada` e `npm run rollback`, com os processos parados. Veja o [relatório de validação e limites](docs/VALIDACAO.md).
