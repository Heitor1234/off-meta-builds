// Modelos experimentais de descoberta (opt-in), portados da branch
// feat/afinidade-heitor e adaptados aos dados atuais (apelidos únicos,
// completude itens+runas). O ranking padrão continua sendo o de engine.js
// (Gabinete/Pra você); nada aqui promove modelo novo automaticamente.
//
// - mechanical ("Afinidade mecânica"): média de desvios de interesse
//   (alvo/5) por conceito, itens, keystone, posição e campeão vs média
//   histórica, encolhidos por n/(n+8), 1 exemplo por família; motivos =
//   2 maiores desvios. Não usa fonte.
// - feed ("Feed do Heitor"): afinidade 38% (ponderada por log(1+n), inclui
//   fonte), raridade -log10(pick) 22%, novidade (campeão nunca avaliado)
//   12%, diversidade 10%, exploração UCB por conceito 8%, completude 5%,
//   vitória encolhida (prior 10/20) 5%, -fadiga por campeão (meia-vida 20)
//   e -0,10 se META; sinais via percentis no pool.
// - feedNoPick: mesmo feed com raridade neutralizada (percentil 0,5).
//   Pick rate é proxy frágil de raridade (denominadores inconsistentes,
//   sem recorte BR/elo) e a ablação sem pick venceu na validação temporal
//   — feed com pick NÃO é promovido; ver docs/ALGORITMO.md.
//
// Famílias já avaliadas (interesse) saem do pool. Builds incompletas com
// rota conhecida entram rotuladas (available/ready preservados na linha),
// nunca no ranking padrão. Lacuna vira percentil neutro 0,5 rotulado nos
// termos; nenhum score pode virar NaN.
import { weights } from "./weights.js";

export const EXPERIMENT_MODELS = ["current", "mechanical", "feed", "feedNoPick"];
export const MODEL_LABEL = {
  current: "Padrão (Gabinete/Pra você)",
  mechanical: "Afinidade mecânica · experimental",
  feed: "Feed do Heitor · experimental",
  feedNoPick: "Feed sem popularidade · experimental",
};

// Score de referência do Gabinete objetivo (sinais ausentes = 0,5 neutro
// rotulado), só para explicação/comparação — o padrão usa engine.js.
export function reference(signals) {
  return (
    Object.entries(weights).reduce(
      (total, [key, w]) => total + w * (signals[key] ?? 0.5),
      0,
    ) * 100
  );
}

const mean = (values) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
const finiteOr = (value, fallback) =>
  Number.isFinite(value) ? value : fallback;

const groupKeys = ["style", "champion", "rune", "source"];
function features(row, source) {
  return [
    ...groupKeys
      .filter((k) => source || k !== "source")
      .map((k) => k + "=" + row[k]),
    ...(row.items || []).map((id) => "item=" + id),
    "position=" + row.position,
  ];
}

// Histórico = votos de interesse já resolvidos em linhas describe()
// (family/style/champion/rune/items/position/source + interest 0–5).
function preference(history, source) {
  const groups = new Map();
  const families = Map.groupBy(history, (r) => r.family);
  const examples = [...families.values()].map((group) => ({
    ...group[0],
    target: mean(group.map((r) => finiteOr(r.interest, 0) / 5)),
  }));
  const prior = examples.length ? mean(examples.map((r) => r.target)) : 0.5;
  for (const row of examples) {
    for (const key of features(row, source)) {
      const stat = groups.get(key) ?? { sum: 0, n: 0 };
      stat.sum += row.target;
      stat.n++;
      groups.set(key, stat);
    }
  }
  return (row) => {
    const effects = features(row, source).map((key) => {
      const { sum, n } = groups.get(key) ?? { sum: 0, n: 0 };
      return {
        key,
        n,
        delta: (sum - n * prior) / (n + 8),
        avg: n ? sum / n : prior,
      };
    });
    const known = effects.filter((e) => e.n);
    const weight = known.reduce((s, e) => s + Math.log1p(e.n), 0);
    const affinity = weight
      ? known.reduce((s, e) => s + Math.log1p(e.n) * e.avg, 0) / weight
      : prior;
    const mechanic = effects.filter((e) => !e.key.startsWith("champion="));
    const correction = mean(mechanic.map((e) => e.delta));
    const reason = mechanic
      .filter((e) => e.n)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
      .slice(0, 2);
    return {
      prior,
      affinity,
      concept: prior + (effects[0]?.delta ?? 0),
      mechanical: prior + correction,
      reason,
      n: effects[0]?.n ?? 0,
    };
  };
}

function similarity(a, b) {
  return (
    ["style", "champion", "rune"].filter((k) => a[k] != null && a[k] === b[k])
      .length / 3
  );
}

// Percentis sem mutar as linhas originais (a branch mutava in-place).
function percentiles(rows, key) {
  const sorted = rows
    .map((r) => r[key])
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const ranks = new Map();
  for (let i = 0; i < sorted.length;) {
    let j = i + 1;
    while (sorted[j] === sorted[i]) j++;
    ranks.set(sorted[i], (i + j - 1) / 2 / Math.max(1, sorted.length - 1));
    i = j;
  }
  return rows.map((row) =>
    sorted.length < 2 ? 0.5 : (ranks.get(row[key]) ?? 0.5),
  );
}

export function experiment(rows, history, options = {}) {
  const model = options.model ?? "mechanical";
  if (!["mechanical", "feed", "feedNoPick"].includes(model)) {
    throw Error(`modelo experimental desconhecido: ${model}`);
  }
  const isFeed = model === "feed" || model === "feedNoPick";
  const rare = model === "feed"; // feedNoPick neutraliza a raridade
  const source = isFeed; // feed inclui fonte; mecânica não
  const limit = options.limit ?? 10;
  const predict = preference(history, source);
  const seen = new Set(history.map((r) => r.family));
  const ratedChampions = new Set(history.map((r) => r.champion));
  let pool = rows
    .filter((r) => r.position && !seen.has(r.family))
    .map((row) => {
      const profile = predict(row);
      const games = row.sample?.games ?? null;
      const victory =
        games && row.wr != null ? (games * row.wr + 10) / (games + 20) : null;
      const rarity = rare && row.pick > 0 ? -Math.log10(row.pick) : null;
      const novelty = Number(!ratedChampions.has(row.champion));
      const exploration = Math.sqrt(
        Math.log(history.length + 2) / (profile.n + 1),
      );
      return {
        ...row,
        ...profile,
        victory,
        rarity,
        novelty,
        exploration,
        complete: Number(Boolean(row.ready)),
        experimental: true,
        model,
        incomplete: !row.available,
      };
    });
  if (isFeed) {
    const keys = ["affinity", "victory", "rarity", "novelty", "exploration", "complete"];
    const pct = Object.fromEntries(keys.map((k) => [k, percentiles(pool, k)]));
    pool = pool.map((row, i) => ({
      ...row,
      terms: Object.fromEntries(keys.map((k) => [k, pct[k][i]])),
    }));
  }
  const selected = [];
  const used = new Set();
  while (selected.length < limit) {
    let best = null;
    for (const row of pool) {
      if (used.has(row.family)) continue;
      const diversity =
        1 - Math.max(0, ...selected.map((item) => similarity(item, row)));
      const fatigue = selected.reduceRight(
        (s, item, i) =>
          s +
          0.025 *
            Number(item.champion === row.champion) *
            2 ** ((i - selected.length + 1) / 20),
        0,
      );
      let value;
      let terms = null;
      if (isFeed) {
        terms = {
          afinidade: 0.38 * row.terms.affinity,
          raridade: 0.22 * row.terms.rarity,
          novidade: 0.12 * row.terms.novelty,
          diversidade: 0.1 * diversity,
          exploracao: 0.08 * row.terms.exploration,
          completude: 0.05 * row.terms.complete,
          vitoria: 0.05 * row.terms.victory,
          fadiga: -fatigue,
          meta: row.category === "meta" ? -0.1 : 0,
        };
        value = Object.values(terms).reduce((s, v) => s + v, 0);
      } else {
        value = row.mechanical + (options.diverse ? 0.04 * diversity : 0);
        terms = { afinidadeMecanica: row.mechanical, diversidade: options.diverse ? 0.04 * diversity : 0 };
      }
      value = finiteOr(value, 0);
      if (
        !best ||
        value > best.value ||
        (value === best.value && String(row.id) < String(best.id))
      ) {
        best = { ...row, value, diversity, fatigue, terms };
      }
    }
    if (!best) break;
    used.add(best.family);
    const factors = best.reason.map(
      (e) => e.key + " " + (e.delta >= 0 ? "+" : "") + e.delta.toFixed(3),
    );
    const termText = isFeed
      ? Object.entries(best.terms)
          .filter(([, v]) => v !== 0)
          .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
          .slice(0, 3)
          .map(([k, v]) => `${k} ${v >= 0 ? "+" : ""}${v.toFixed(3)}`)
          .join(" · ")
      : "";
    selected.push({
      ...best,
      adjustments: best.reason,
      rankingScore: best.value,
      reason:
        MODEL_LABEL[model] +
        (best.incomplete ? " · incompleta (pendente de itens/runas)" : "") +
        " · " +
        (termText || factors.join(" · ") || "sem histórico comparável") +
        (termText && factors.length ? " · " + factors.join(" · ") : ""),
    });
  }
  return selected;
}
