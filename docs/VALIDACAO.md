# Validação local · 12/12/2026

Origem 8e6e96d91a41401edca54209a50755025fc1dedb na main. A branch feat/gabinete-da-meta conserva os JSON byte a byte. Recontagem das páginas por campeão antes e depois, sem somar as listas de criador novamente.

| Medida | Antes | Depois |
|---|---:|---:|
| Campeões | 173 | 173 |
| Combinações com builds | 730 | 730 |
| Combinações com dados | 260 | 260 |
| IDs distintos | 4163 | 4163 |
| Estatísticas | 3934 | 3934 |
| Curadoria | 100 | 100 |
| Vinylol | 79 | 79 |
| Mylon | 50 | 50 |

SHA-256 dos IDs ordenados separados por LF sem LF final, bd6ff39afd2d5f5d940a71137bce3f2f5a54f69b077d408d23110dcee300b1d1. A coleção exclusiva do Vinylol traz 57 entradas. TOP, JUNGLE, MID, ADC e SUPORTE mantêm suas páginas. A busca, #/campeao/Nautilus/support, #/criador/vinylol, #/criador/mylon e #/favoritos seguem disponíveis. A tela antiga empilhava as fichas integrais. A nova põe as referências em paralelo no desktop e recolhe detalhes, auditoria e leitura visual.

Grafiphi ausente na busca de skills instaladas. Planning orientou o núcleo compartilhado e a separação do perfil. Frontend-design orientou a capa de humor, alinhamento à esquerda e a comparação META e OFF-META. Roxo #181328, menta #72ead0, rosa #ffa0cb, amarelo #ffdb73 para diversão. Impact e Trebuchet MS com fallback. Arte e ícones do Data Dragon. A confiança aparece em texto. A identidade é própria da biblioteca. O conector entrega dados textuais ao Muse.

| Tela | Desktop | Celular |
|---|---|---|
| Busca | [1280](capturas/busca1280.png) | [390](capturas/busca390.png) |
| Comparação | [1280](capturas/card1280.png) | [390](capturas/card390.png) |
| Meia estrela | [1280](capturas/nota1280.png) | [390](capturas/nota390.png) |

## Demonstração

“Me dê três Nautilus suporte bem estranhos, com pico cedo” devolveu duas famílias elegíveis. Glacial vem primeiro pela troca de keystone, com B 0,25 e base 0,303305. Âncora do Time vem em segundo. “Dou 4,5 para o segundo” gravou 9 meios pontos no ID Nautilus:support:offmeta:statistical:3190-3075-2504@16.24.1. O Chrome leu 4,5, editou para 3 e removeu offline. O MCP confirmou a remoção após reconectar e a ordem original voltou. Também foram testados voto pelo teclado, revisão concorrente, retry, reinício, favorito legado e uma ficha parcial do Mylon.

No [OP.GG](https://op.gg/lol/champions/nautilus/build/support), lol_get_champion_analysis retornou 3190/3109/2524 em 155 partidas e lol_list_lane_meta_champions retornou Nautilus em 3919 partidas. As populações podem diferir. [League of Graphs](https://www.leagueofgraphs.com/en/champions/items/nautilus/support) também mostra Medalhão, Juramento e Espinhos entre as variantes. Nenhum desses agregados foi somado.

## Cinco resultados reais do catálogo

Seed 1, perfil vazio, patch 16.24.1, limite 5. Fonte estatística OP.GG global conforme fichas importadas. Os quatro primeiros têm aviso de baixa viabilidade. O quinto ocupa a vaga de exploração. Cada contribuição já inclui seu peso. R, E e P desconhecidos recebem 0,5 internamente. A base não é probabilidade de vitória.

| ID legado | R | B | Rota | Campeão | E | P | Base |
|---|---:|---:|---:|---:|---:|---:|---:|
| low-warwick-jungle-lobo-carrasco:jungle | 0.1225 | 0.49 | 0.05945 | 0.006243 | 0.025 | 0.03 | 0.733193 |
| low-malphite-mid-muralha-no-meio:mid | 0.1225 | 0.392 | 0.13195 | 0.001792 | 0.025 | 0.03 | 0.703242 |
| low-sion-top-trem-de-carga-de-noxus:top | 0.1225 | 0.4508 | 0.07395 | 0.002428 | 0.025 | 0.03 | 0.704678 |
| low-varus-adc-flecha-de-cerco:adc | 0.1225 | 0.49 | 0.0319 | 0.006532 | 0.025 | 0.03 | 0.705932 |
| Blitzcrank:support:offmeta:statistical:3190-3109-3110 | 0.1225 | 0.098 | 0 | 0.001676 | 0.025 | 0.03 | 0.277176 |

A rota vale 14,5% × (1 − role_rate) do OP.GG. A raridade geral vale 1% × fração de campeões com volume estimado superior. Estimamos o volume dividindo partidas na posição mais frequente pela fração observada nessa posição. As taxas vêm arredondadas. A ausência de dados recebe valor neutro. O arquivo route-rates.json só vale para o patch e a data da coleta. Para regenerar, salve o texto de lol_list_lane_meta_champions com position all, lang en_US e campos champion, play, pick_rate e role_rate para cada posição. Rode `python3 scripts/route-rates.py arquivo.txt`. A importação confere campeão, rota e tamanho de amostra.

## Limites da entrega

- O snapshot cobre um patch. Sem chave Riot, o adaptador de partidas foi exercitado com fixture na normalização. Faltam a série regional de quatro patches, classificação de especialistas e pro play, atribuição de família via timeline e controles de ouro antes da compra. Bootstrap e percentis existem como cálculos isolados. Os picos exibidos são hipóteses. B compara núcleo (40%), conceito (35%) e keystone (25%) com a META mais próxima do mesmo campeão e rota. O ranking exige diferença positiva e referência comparável. A ordem de compra tem peso zero.
- A fila de evidências exige revisão manual. A varredura cobre Data Dragon, referência de suporte e o adaptador Riot. Atualização social, investigação multilíngue, cruzamento automático das demais fontes e promoção de candidatos continuam pendentes. A procedência por campo depende do detalhe da ficha legada.
- O replay mede apenas eventos locais. Sem avaliações reais, faltam validação temporal, simulação de pesos, ajuste de transferência entre patches e comparação de modelos com amostras suficientes. A lista de notas mantém a revisão de remoção para detectar conflitos.
- A Vercel está em modo estático com persistência local por navegador. O perfil compartilhado com MCP exige a origem local. Pareamento remoto, conexão ao Muse e interface visual no espaço não foram testados. O cliente da demo envia os argumentos estruturados das perguntas. A interpretação natural depende do cliente Muse.
