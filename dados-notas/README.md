# 📊 OFF-Meta Builds — dados do banco de notas (branch de dados)

> **O que é isto:** fotografia completa e documentada das avaliações do Heitor
> (371 builds avaliadas, 384 eventos, média 4,20 estrelas;
> distribuição 0★=0, 1★=14, 2★=15, 3★=60, 4★=76, 5★=206; patch 16.24.1, exportado em 2026-12-13T00:02:14.609Z UTC).
> Objetivo: tratar os dados e descobrir uma **equação que indique as melhores
> builds/campeões** para ele, simulando um **algoritmo de feed de rede social
> (TikTok/Instagram)** — afinidade aprendida das estrelas + bizarrice/raridade +
> novidade/diversidade, vitória como tempero mínimo.

## ⭐ Escala das estrelas (leia antes de modelar)

**0–5 = quão off-meta e interessante a build é.** 5 = off-meta e interessante;
0 = totalmente meta ou zero interessante. Não é diversão nem força. Utopia: a
build mais bizarra possível, com boneco que ninguém joga, do jeito mais estranho
possível, com 100% de win rate (impossível — é a direção).

## 📁 Arquivos

| Arquivo | Conteúdo |
|---|---|
| `ratings-modelo.csv` | **Comece aqui para a equação**: 1 linha/build, alvo `estrelas_alvo`, variáveis limpas e derivadas sem vazamento (médias leave-one-out, win rate encolhida, raridade, flags). |
| `ratings-current.csv` | Todas as variáveis achatadas por build avaliada (itens/runas/feitiços com ids e nomes, fonte/link, completude, snapshot). |
| `ratings-events.csv` | Histórico completo de votos (dar/mudar/remover), append-only por `event_id`. |
| `ratings-export-2026-12-12.json` | Exportação integral sem perda (build resolvida + snapshot de cada voto). |
| `ALGORITMO.md` | Desenho da equação/feed: termos, pesos hipotéticos, como calcular cada um, validação temporal e vieses. |
| `catalogo.json` | Itens/runas/feitiços do Data Dragon (ids → nomes, stats, tags). |
| `rename-map.json` | build_id → nome atual (apelidos únicos); `nome_no_snapshot` nos CSVs guarda o nome ao votar. |
| `gerar_dataset.py` | Regenera CSVs, planilha .xlsx (9 abas), README e manifesto a partir do JSON. |

## 📗 E a planilha Excel?

O `.xlsx` é binário e **não vai para o GitHub** (o conector só aceita texto
UTF-8). Os CSVs acima carregam os mesmos dados; para regenerar a planilha
completa (Capa, Notas atuais, Modelo, Algoritmo, Fontes e links, Eventos,
Estatísticas, Dicionário, Observações):

```bash
pip install openpyxl
python3 gerar_dataset.py
```

## ⚠️ Vieses (importante para a equação)

- Quase não há notas 0/1: o Heitor rankeou primeiro o que interessa. O modelo
  aprende bem o que ele ama, mal o que rejeita — rodada de notas negativas em
  builds meta/sem graça é o próximo experimento.
- Win/pick rate só existem para parte das builds (OP.GG); criador/curadoria não
  têm estatística pública. Vazio = sem dado, nunca zero. Amostra mediana
  minúscula: usar `win_rate_encolhida_k20`/Wilson, nunca o cru.
- Validar com **split temporal** (`ordem_temporal_nota`), métricas de ranking
  (NDCG@10, Precision@10) e baselines — detalhes em `ALGORITMO.md`.

## 🔄 Proveniência

Banco autoritativo no espaço Muse `off-meta-builds`; espelho no site
off-meta-builds.vercel.app sincronizado por `event_id`. Esta pasta é uma
fotografia datada para análise/versionamento — não é o banco vivo.
