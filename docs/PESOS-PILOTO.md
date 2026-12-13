# Pesos do Gabinete: atual vs proposta para o piloto

Comparação offline dos pesos do score do Gabinete da Meta, no mesmo conjunto de builds, feita em 12/12/2026 (patch 16.24.1). A proposta move 5 pontos percentuais da raridade da rota para a diferença da META:

| Critério | Atual | Piloto |
|---|---:|---:|
| Diferença da build em relação à META (B) | 39,5% | 44,5% |
| Raridade da build (R) | 30% | 30% |
| Raridade da rota para o campeão (L) | 14,5% | 9,5% |
| Pico de poder diferente da META (P) | 6% | 6% |
| Raridade geral do campeão (C) | 5% | 5% |
| Efetividade (E) | 5% | 5% |

Δ de score = 5 × (B − L) pontos (escala 0–100), com sinais 0–1 e lacuna = 0,5 rotulada.

## Método em uma frase

Conjunto: as 3.291 builds OFF-META elegíveis ao Gabinete (itens + runa principal, incluindo curadoria/@vinylol1/Mylon rotulados; B positivo ou desconhecido), componentes calculados pelo engine atual sobre a biblioteca vigente, posições ordinais sem teto por família/campeão. Validação contra as 371 notas de interesse (339 no conjunto), NDCG com ganho 2^estrelas−1 e split temporal com teste nas últimas 75 notas.

## Resultados

- Rankings quase idênticos: Spearman 0,994; sobreposição 7/10, 22/25, 44/50, 87/100.
- Δ zero em 63,1% do conjunto: B e L faltam juntos nas rotas sem META comparável (2.072 builds), e P é lacuna em todas.
- Sobe quem é muito diferente da META na rota normal do campeão (ex.: Warwick jungle B=1,00/L=0,41, 6º → 1º; Renata suporte B=0,92/L=0,00 entra no top 50). Cai quem só era exótico pela rota (ex.: Sylas top B=0,67/L=0,92 sai do top 50).
- Contra as notas: teste temporal idêntico (NDCG@10 0,775 nos dois); nas 339 avaliadas, NDCG@10 0,611 → 0,608 e NDCG@50 0,718 → 0,725, diferenças dentro do ruído (bootstrap cruza zero). Correlação de (B−L) com as estrelas ≈ 0.

## Decisão

Manter os pesos atuais como padrão e testar a proposta como experimental no piloto cego. A ideia é coerente com o objetivo (mudar a forma de jogar vale mais que só trocar de rota), mas os dados atuais não mostram ganho. Antes de promover: coletar B/L nas rotas sem referência META e notas baixas (0/1) para existir sinal de rejeição.

Relatório completo, CSV build a build e script reproduzível: `research_notes/off-meta-pesos-piloto-20261212/` (report.md, comparacao-pesos.csv, gerar-comparacao.mjs).
