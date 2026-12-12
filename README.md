# OFF-Meta Builds

Biblioteca interativa de builds **META** e **OFF-META** de League of Legends: todos os campeões, as 5 rotas (TOP, JUNGLE, MID, ADC, SUPORTE), itens, páginas de runas e selos de efetividade — incluindo builds improváveis com aviso de chance baixa, sem descartá-las.

## Referências obrigatórias

- **@vinylol1** (Instagram) — builds exóticas nomeadas, com lista exclusiva na biblioteca.
- **Mylon** (YouTube @mylonzete) — builds exóticas do canal, com lista exclusiva na biblioteca.

## Regra obrigatória

Toda build, de qualquer fonte, mostra **todos os itens + a página de runas**. A ordem de compra é bônus: quando não detectada, a build indica "Ordem de compra não identificada" e continua disponível para uso. Nada é inventado: campo não confirmado fica marcado como provável/não confirmado.

## Atualização

Varreduras diárias às 14h e às 23h30 (America/Sao_Paulo): patch novo, estatísticas, publicações novas do @vinylol1, vídeos novos do Mylon e a fila de builds pendentes de itens/runas.

## Hospedagem

Site estático na raiz do repositório (`index.html`, `app.js`, `styles.css`, `data.json`), pronto para a Vercel sem build step. O `data.json` é gerado por `scripts/build_data.py` a partir dos dados locais (OP.GG patch 16.24 + Data Dragon 16.24.1 pt-BR).
