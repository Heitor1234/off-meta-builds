# Implantação local no Muse Code

Use Node.js 22.22.3 ou superior e Python 3.

```sh
git clone --branch feat/gabinete-da-meta https://github.com/otisrib64/off-meta-builds.git
cd off-meta-builds
npm ci
npm test
npm start
```

O site abre em http://127.0.0.1:8170/. Para testar o site e o MCP em conjunto, rode `npm run demo` com o Google Chrome instalado.

## Conectar o Gabinete da Meta

Adicione a entrada de [muse.example.json](muse.example.json) ao bloco `mcp_servers` do Muse Code. Substitua `/CAMINHO/off-meta-builds/mcp.js` pelo caminho absoluto do checkout. Em uma nova sessão, abra `/mcp` e confirme que `gabinete-da-meta` está disponível. Site e MCP compartilham o SQLite quando executados com o mesmo usuário e `OFF_META_DIR`. O caminho padrão é `~/.off-meta/profile.sqlite`.

1. Chame `get_coverage` para confirmar o acesso ao catálogo.
2. Chame `recommend_builds` com `{"objective":true,"limit":10}`. Passe o `build_version_id` a `explain_score` para explicar a nota base e o ajuste da amostra.
3. Para uma avaliação solicitada pelo usuário, são duas notas separadas: interesse OFF-META via `list_interests`/`set_interest`/`remove_interest` (estrelas inteiras `stars` 0–5: 5 = off-meta e interessante, 0 = totalmente META/nada interessante; remover é diferente de nota 0) e diversão pós-jogo via `list_ratings`/`set_rating`/`remove_rating` (`half_stars` 1–10, ou seja 0,5–5,0 em meios pontos, só depois de jogar). Revisões são independentes por nota; reutilize o mesmo `event_id` ao repetir a operação. `recommend_builds` aceita `model` `current` (padrão), `mechanical`, `feed` e `feedNoPick` (experimentais opt-in; `objective:true` tem precedência) — ver [docs/ALGORITMO.md](docs/ALGORITMO.md).
4. As varreduras oficiais (14h/23h30) rodam fora deste repo; não há coleta própria aqui. Consulte o [README](README.md) para importação e rollback e [docs/RATINGS.md](docs/RATINGS.md) para a sincronização das notas com o site.

O conector usa MCP stdio e perfil pessoal local. A validação automatizada usa um cliente MCP de teste. A conexão ao vivo com o Muse Code está pendente.
