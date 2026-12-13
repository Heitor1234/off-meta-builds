// Pesos do score do Gabinete da Meta (sinais B/R/L/P/C/E, soma = 1).
// "current" é o padrão vigente; "pilot" é a proposta experimental opt-in
// que move 5 pontos da raridade da rota (L) para a diferença da META (B).
// Comparação offline em docs/PESOS-PILOTO.md: rankings quase idênticos
// (Spearman 0,994), validação temporal igual — não promovido a padrão.
export const weights = { R: 0.30, B: 0.395, L: 0.145, C: 0.05, E: 0.05, P: 0.06 };
export const pilotWeights = { R: 0.30, B: 0.445, L: 0.095, C: 0.05, E: 0.05, P: 0.06 };
export const weightConfigs = { current: weights, pilot: pilotWeights };
export const WEIGHT_LABEL = {
  current: "Pesos atuais (padrão)",
  pilot: "Pesos do piloto (experimental)",
};
// Aceita "current" | "pilot" ou um objeto de pesos; devolve sempre uma
// cópia, para nenhuma configuração mutar o estado global.
export function resolveWeights(config) {
  if (config == null || config === "current") return { ...weights };
  if (config === "pilot") return { ...pilotWeights };
  if (typeof config === "object") return { ...weights, ...config };
  throw Error("Configuração de pesos desconhecida: " + config);
}
export const params = {
  ridge: 5,
  prior: 50,
  transfer: 0.7,
  diversity: 0.15,
  minimum: 100,
  smallSamplePenalty: 0.25,
  concentratedSamplePenalty: 0.18,
  players: 20,
  share: 0.2,
  window: 5,
};
