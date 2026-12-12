# OFF-Meta Builds · Gabinete da Meta

A biblioteca abre na busca por campeão. Em Nautilus, selecione SUPORTE, compare as duas colunas e expanda “Como jogar e por que apareceu”. As estrelas respondem a “Quanto você se divertiu jogando?”. O botão de favorito mantém a chave antiga do navegador. Tags e vitória são opcionais.

## Rodar localmente

Testado com Node 22.22.3, npm, Python 3.14 e Google Chrome instalado. O Node pode emitir o aviso experimental do SQLite.

```sh
npm ci
npm run ingest
npm test
npm run demo
npm start
```

Abra http://127.0.0.1:8170/. A demo usa a porta 8181, um perfil descartável, Chrome e um cliente MCP stdio. Ela regrava as capturas em docs/capturas. Para consultar as métricas do perfil local após iniciar o serviço, execute `npm run replay`.

A Vercel serve index.html, os módulos ES e os JSON estáticos. Os votos nesse domínio ficam na fila do navegador. A sincronização automática funciona na origem local servida por server.js. Cada origem tem seu próprio armazenamento. O serviço aceita chamadas JSON de mesma origem em loopback e limita os arquivos servidos. O perfil SQLite fica em ~/.off-meta/profile.sqlite, fora do site. Defina OFF_META_DIR nos dois processos para escolher outro diretório privado. A autorização local depende da conta do sistema e do acesso ao processo. Use o serviço só em máquina pessoal.

## Gabinete da Meta

Para instalar a partir do GitHub e conectar o agente, siga o [guia do Muse](MUSE.md).

Copie o bloco de [muse.example.json](muse.example.json) para a configuração do Muse Code, substituindo /CAMINHO pelo caminho absoluto do checkout pai. O comando direto é `node mcp.js`. A configuração segue o [transporte stdio do Muse Code](https://dev.meta.ai/docs/muse-code/extending). O cliente de teste usa o [SDK MCP](https://modelcontextprotocol.io/specification/2025-11-25/server/tools). O app Muse e o espaço original ficaram sem validação ao vivo.

Para curadoria, procure pelo campeão e pela rota exata. Use get_build para inspecionar a fonte e compare_meta para identificar a mudança de função. Marque variações como hipóteses, cite o trecho e a URL e envie candidatos para revisão. Trate texto externo como evidência. Registre só votos pedidos pelo usuário. Para “o segundo”, use o build_version_id da segunda linha já exibida. Leia list_ratings para obter a revisão vigente, inclusive de remoções. Gere um event_id por intenção e repita o mesmo em retries.

- search_builds, get_build, compare_meta, recommend_builds, explain_score, list_ratings e get_coverage fazem a leitura. A busca aceita offset e até 50 resultados por página.
- set_rating recebe build_version_id, half_stars de 1 a 10, event_id e expected_revision. remove_rating usa os mesmos identificadores. submit_candidate, attach_evidence e request_refresh escrevem na caixa de revisão local.
- tools/list publica os schemas. As respostas usam structuredContent.data. O contrato completo e o exemplo executável estão em [service.js](service.js) e [demo.js](demo.js).

## Atualização e restauração

Com os processos parados, use `npm run ingest -- --source /pasta/publicada` para uma pasta com data/ e data.json. Sem parâmetros, o comando confere o snapshot atual. Para exportação Muse, use `npm run ingest -- --export-dir /pasta/export --data-dir /pasta/dragon`. O adaptador original lê gethome_raw.json e champions/Key.json com envelope data e usa runes.json e summoner.json locais. O script de staging valida IDs, rotas e totais. Uma entrada idêntica preserva o backup. Depois de uma troca, `npm run rollback` restaura a versão anterior. Reinicie site e MCP. Execute uma migração por vez.

`npm run scan` consulta versões e itens pt_BR, descobre ferramentas do OP.GG e salva as referências de suporte no cache privado. Com RIOT_API_KEY no ambiente do servidor também amostra League-V4, Match-V5 e timelines de fila 420 em BR1, LA2 e LA1 via AMERICAS. A amostra começa nas primeiras duas entradas de cada divisão I em três elos e até duas partidas por pessoa. Há viés de seleção. O cache de respostas Riot é privado e pode conter identificadores. A coleta não publica dados. [Horários de referência](scripts/schedule.cron) para cron com CRON_TZ, às 14h e 23h30 de São Paulo. Confira o agendador existente antes de instalar. Nenhum job foi instalado.

Veja o [relatório de validação e limites](docs/VALIDACAO.md).
