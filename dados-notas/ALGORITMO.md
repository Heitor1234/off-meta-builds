# Algoritmo de recomendação estilo feed (hipótese a validar)

Objetivo do Heitor: descobrir uma equação que indique as melhores builds/campeões
para os objetivos dele, simulando um feed de rede social (TikTok/Instagram):
o sistema mostra builds, ele reage com estrelas (0–5 = off-meta e interessante),
e o feed aprende o gosto dele — com bizarrice/raridade mandando e vitória como
tempero mínimo. Tudo abaixo é **hipótese de desenho**, exceto os números medidos
das notas, que estão na aba Estatísticas / seção de correlações.

## Função de score proposta (por build candidata, na sessão)

```
score = 0,38 · afinidade        (gosto aprendido das estrelas)
      + 0,22 · bizarrice        (raridade/off-meta)
      + 0,12 · novidade         (ainda não vista / fonte nova)
      + 0,10 · diversidade      (difere do que já apareceu na sessão)
      + 0,08 · exploração       (incerteza: UCB sobre grupos pouco avaliados)
      + 0,05 · completude       (itens + runas prontos para usar)
      + 0,05 · vitória          (win rate encolhida — tempero, nunca prato principal)
      − fadiga                  (campeão/conceito repetido na sessão, decai com o tempo)
      − penalidade_meta         (categoria meta / pick rate alto)
```

Cada termo normalizado para 0–1 (percentil dentro do conjunto candidato).

## Como calcular cada termo a partir das variáveis da planilha

| Termo | Variáveis (aba Modelo) | Cálculo sugerido |
|---|---|---|
| Afinidade | media_loo_conceito, media_loo_campeao, media_loo_keystone, media_loo_fonte, n_ap_nucleo, fracao_ap_completa, classe_* | Média ponderada das médias LOO (peso por log(n_loo+1)), reescalada (média−0)/5; depois, regressão/GBM sobre as flags quando houver notas negativas suficientes. |
| Bizarrice | raridade_menos_log10_pick, chance_baixa, eh_meta, categoria, rota fora do lugar (rota_* × classe_*) | Percentil de −log10(pick_rate); build de criador/curadoria sem pick_rate recebe bizarrice pela fonte + conceito incomum para a classe do campeão. |
| Novidade | ordem_temporal_nota, fonte, data da build | 1 se nunca exibida/avaliada; bônus para fonte/campeão nunca avaliado, decaindo após exibições sem nota. |
| Diversidade | conceito, campeão, keystone dos já exibidos | Re-ranking MMR: penaliza similaridade (mesmo campeão/conceito/keystone) com o topo já montado do feed. |
| Exploração | n_loo_* (contagens) | UCB: bônus ∝ sqrt(log(total_notas+1)/(n_grupo+1)) — mostra o que o modelo ainda não conhece, como o TikTok testa vídeos novos. |
| Completude | trio_completo, completude_itens/runas | Build pronta para usar (itens+runas) ganha; pendente não some, só desce. |
| Vitória | win_rate_encolhida_k20, win_rate_wilson_inferior | Só a versão encolhida/Wilson; peso pequeno por decisão do Heitor. |
| Fadiga | histórico da sessão | Cada exibição do mesmo campeão/conceito soma penalidade com decaimento exponencial (meia-vida ~20 itens do feed). |

## Loop de aprendizado (o "feed")

1. **Candidatos**: biblioteca inteira (4.163 builds), filtrando já avaliadas com nota
   definitiva quando o objetivo é descobrir build nova.
2. **Ranking**: score acima + MMR para diversidade no topo.
3. **Exploração**: ε≈15% das posições reservadas a builds de alta incerteza
   (conceito/campeão/fonte pouco avaliados) — sem isso o feed vira bolha.
4. **Feedback**: estrelas (sinal forte), favoritar, abrir detalhe, tempo de leitura,
   pular rápido (sinal fraco negativo), jogou + vitória/derrota (outcome, hoje vazio).
5. **Atualização**: médias LOO/expansivas recalculadas a cada nota; pesos dos termos
   reajustados por validação temporal, nunca no achismo.

## Validação honesta

- **Split temporal**: treinar nas notas mais antigas, testar nas 20% mais recentes
  (ordem_temporal_nota). Nunca split aleatório: vazaria o futuro e inflaria o resultado.
- **Métricas de ranking**: NDCG@10/@20 e Precision@10 (fração de notas ≥4 no topo),
  Spearman entre score e estrelas no teste; MAE só como referência.
- **Baselines obrigatórios**: média global, média LOO de conceito sozinha, e o
  Gabinete da Meta atual. A equação nova só vale se bater os três no teste temporal.
- **Ablação**: remover um termo por vez (principalmente vitória) e medir o efeito —
  é assim que se descobre o peso real de cada ingrediente.

## Vieses atuais (fato medido, não hipótese)

- Quase não há notas negativas: sem 0/1 suficientes, o modelo aprende o que o Heitor
  ama, mas mal o que ele rejeita. Rodada de notas em builds meta/sem graça é o
  experimento mais valioso agora.
- Seleção enviesada: ele avaliou primeiro o que já interessava (criadores e conceitos
  AP dominam). Médias por grupo descrevem o gosto dentro do avaliado, não a biblioteca.
- Estatística pública só existe para parte das builds (OP.GG); criador/curadoria não
  têm win/pick rate — ausência é informação de fonte, não zero.
- Amostras minúsculas (mediana de poucos jogos) tornam win rate cru enganoso:
  sempre encolher (k=20) ou usar Wilson.
- Uma única sessão de ranking concentra o tempo: ordem_temporal pode confundir
  "gosto" com "o que ele estava vendo naquela hora" (fadiga/âncora).
