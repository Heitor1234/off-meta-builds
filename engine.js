import usage from "./route-rates.json" with { type: "json" };
import { weights, params, resolveWeights } from "./weights.js";
import { keystoneIdOf, hasItems, isAvailable } from "./ratings-core.js";
export { isAvailable };
const clamp = (x) => Math.min(1, Math.max(0, x));

export function wilson(v, n) {
  if (!n || v < 0 || v > n) return null;
  const p = v / n,
    z = 1.96,
    d = 1 + (z * z) / n,
    c = p + (z * z) / (2 * n),
    h = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n);
  return [(c - h) / d, (c + h) / d];
}
export function rarity(group) {
  if (!group?.coverage || !Number.isInteger(group.hits)) return null;
  const interval = wilson(group.hits, group.total);
  return interval ? clamp(Math.log10(0.1 / interval[1]) / 2) : null;
}
export function effectiveness(v, n, b) {
  if (!n || b == null) return null;
  const q = (v + params.prior * b) / (n + params.prior);
  return clamp(0.5 + (q - b) / 0.2);
}
const key = (b) => keystoneIdOf(b);
const core = (b) => [...new Set(b.coreIds || [])].sort((a, b) => a - b);
export const family = (b) =>
  [b.championKey, b.position, b.concept, core(b).join("-"), key(b)].join("/");
export const version = (b, patch) => b.id + "@" + patch;
const distance = (a, b) =>
  1 - a.filter((x) => b.includes(x)).length / new Set([...a, ...b]).size;
function unusual(build, reference) {
  const items = distance(core(build), core(reference));
  const rune = Number(key(build) !== key(reference));
  const mechanic = Number(build.concept !== reference.concept);
  return 0.4 * items + 0.25 * rune + 0.35 * mechanic;
}

function comparable(build) {
  return Boolean(core(build).length && key(build) && build.concept);
}

function buildDifference(build, meta) {
  if (!comparable(build)) return null;
  const references = meta.filter(reference =>
    reference.championKey === build.championKey &&
    reference.position === build.position && comparable(reference)
  );
  if (!references.length) return null;
  return Math.min(...references.map(reference => unusual(build, reference)));
}

// Elegível para o Gabinete (regra do Heitor): itens + runa principal
// presentes, incluindo curadoria/@vinylol1/Mylon. Estatística ausente não
// exclui: o score fica parcial e rotulado, nunca inventado.
export function eligible(b, catalog) {
  if (!b.position || b.category !== "offmeta" || !isAvailable(b)) return false;
  const items = [...(b.fullIds || []), ...core(b)].filter(Boolean);
  if (catalog && items.some((id) => !catalog.items[id])) return false;
  if (catalog && key(b) && !catalog.runes[key(b)]) return false;
  return true;
}
// Completa no sentido estrito (página de runas inteira) — usado só como
// informação de completude, não como gate do ranking.
export function ready(b, catalog) {
  const r = b.runes;
  return Boolean(
    b.position &&
    b.synergy &&
    b.requiredTrio?.items === "complete" &&
    b.requiredTrio.runes === "complete" &&
    r?.primaryIds.length === 4 &&
    r.secondaryIds.length === 2 &&
    r.statModIds.length === 3 &&
    [...r.primaryIds, ...r.secondaryIds].every((id) => catalog.runes[id]) &&
    r.statModIds.every((id) => catalog.statMods[id]) &&
    b.fullIds.length &&
    [...b.fullIds, ...core(b), b.bootsId]
      .filter(Boolean)
      .every((id) => catalog.items[id]),
  );
}
function sampleQuality(games, players, share) {
  // Penalidade forte e logarítmica para amostras minúsculas: 1 partida
  // perde ~0,21, 5 perdem ~0,15, 15 perdem ~0,10, 100+ não perdem.
  // Sem amostra conhecida (criador/curadoria) não há penalidade de tamanho:
  // o score é parcial/rotulado, não punido como se fosse amostra de 1.
  const size = games == null ? 1 : clamp(Math.log10(games + 1) / 2);
  const diversity = players == null ? 1 : clamp(players / params.players);
  const balance = share > 0 ? Math.min(1, params.share / share) : 1;
  const penalty = params.smallSamplePenalty * (1 - size) +
    (players == null && share == null
      ? 0
      : params.concentratedSamplePenalty * (1 - Math.min(diversity, balance)));
  return { games, players, share, penalty };
}

function distinctivePeak(peak) {
  if (!Number.isFinite(peak?.intensity) || !Number.isFinite(peak?.metaDifference)) {
    return null;
  }
  return clamp(peak.intensity) * clamp(peak.metaDifference);
}

export function score(b, meta, e = {}) {
  const groups = [e.br, e.other, e.history].map(rarity);
  // R (raridade da build): grupos regionais quando existirem; senão, proxy
  // honesto pelo tamanho da amostra observada (menos partidas = mais rara).
  // Criador/curadoria sem amostra: R ausente, peso renormalizado.
  let R = groups.every((x) => x == null)
    ? null
    : groups.reduce((sum, x, i) => sum + (x ?? 0.5) * [0.65, 0.2, 0.15][i], 0);
  if (R == null && b.play != null) {
    R = clamp(1 - Math.log10(b.play + 1) / 3);
  }
  const B = buildDifference(b, meta);
  // E (efetividade): win rate da build com encolhimento contra a baseline
  // da rota (win rate ponderado das builds META do mesmo campeão+rota, ou
  // baseline explícita). Sem estatística da build: E ausente.
  let baseline = e.baseline ?? null;
  if (baseline == null) {
    const refs = (meta || []).filter((r) => r.play && r.winRate != null);
    const totalPlay = refs.reduce((sum, r) => sum + r.play, 0);
    if (totalPlay > 0) {
      baseline = refs.reduce((sum, r) => sum + r.play * r.winRate, 0) / totalPlay;
    }
  }
  const games = e.games ?? b.play ?? null;
  const wins = e.wins ?? (b.play != null && b.winRate != null ? Math.round(b.play * b.winRate) : null);
  const signals = {
    R,
    B,
    L: e.routeShare == null ? null : 1 - e.routeShare,
    C: e.championRarity ?? null,
    E: effectiveness(wins, games, baseline),
    P: distinctivePeak(e.peak),
  };
  const shrink = e.share ? Math.min(1, params.share / e.share) : 1;
  const w = resolveWeights(e.weights);
  // Sinais ausentes NÃO entram como neutro: os pesos conhecidos são
  // renormalizados e o score é rotulado parcial (knownWeight < 1).
  const known = Object.entries(w).filter(([k]) => signals[k] != null);
  const knownWeight = known.reduce((sum, [, w]) => sum + w, 0);
  const contributions = Object.fromEntries(
    Object.entries(w).map(([k, weight]) => [
      k,
      // Concentração só reduz desvios positivos; nunca recompensa.
      signals[k] == null ? null : weight * (signals[k] > 0.5 ? 0.5 + shrink * (signals[k] - 0.5) : signals[k]),
    ]),
  );
  // Renormaliza os pesos conhecidos, mas encolhe o resultado em direção ao
  // neutro conforme a fração conhecida: score com 5% de sinais conhecidos
  // não pode liderar como se fosse completo. Rotulado parcial na UI.
  const renormalized = knownWeight > 0
    ? known.reduce((sum, [k]) => sum + contributions[k], 0) / knownWeight
    : 0.5;
  const base = 0.5 + (renormalized - 0.5) * Math.sqrt(knownWeight);
  const interval =
    b.play && b.winRate != null
      ? wilson(Math.round(b.play * b.winRate), b.play)
      : null;
  return {
    signals,
    contributions,
    weightsName: typeof e.weights === "string" ? e.weights : "current",
    shrink,
    base,
    knownWeight,
    partial: knownWeight < 0.999,
    baseline,
    interval,
    sample: sampleQuality(games, e.players, e.share),
    groups,
    confidence:
      games >= params.minimum &&
      e.players >= params.players &&
      e.share <= params.share
        ? "triagem atendida"
        : "exploratória",
    region: groups[0] == null ? "exploração internacional" : "BR",
  };
}
export function describe(b, meta, index, e) {
  const current = index.meta.patch === usage.patch && index.meta.collectedAt === usage.collectedAt;
  const routeShare = current ? usage.rates[b.championKey + "/" + b.position] : null;
  const championRarity = current ? usage.championRarity[b.championKey] : null;
  const result = score(b, meta, { routeShare, championRarity, ...e });
  const early =
    b.layer === "keystone" ||
    (b.position === "support" && b.coreIds?.[0] === 3190);
  const peak =
    b.layer === "keystone"
      ? "Primeira ativação da runa"
      : b.coreIds?.length
        ? "Ao fechar " +
          (index.catalog.items[b.coreIds[0]]?.name ?? "o primeiro item")
        : "Desconhecido";
  const features = [
    b.concept,
    b.position,
    "r" + key(b),
    early ? "cedo" : "outro",
    ...core(b).map((id) => "i" + id),
  ].filter(Boolean);
  const x = Object.fromEntries(
    features.map((k) => [k, 1 / Math.sqrt(features.length)]),
  );
  x[b.championKey] = 0.05;
  for (const [k, v] of Object.entries(result.signals)) {
    if (v != null) x[k] = v * (k === "C" ? 0.05 : 1);
  }
  return {
    ...result,
    x,
    peak,
    early,
    family: family(b),
    build_version_id: version(b, index.meta.patch),
    ready: ready(b, index.catalog),
    eligible: eligible(b, index.catalog),
    available: isAvailable(b),
    layer: b.layer,
    category: b.category,
    name: b.name,
    id: b.id,
    position: b.position,
    champion: b.championKey,
    style: b.concept,
    wr: b.winRate,
    // Campos dos modelos experimentais (experiment.js): núcleo, keystone,
    // fonte/camada e pick rate observado (proxy frágil — ver docs).
    items: core(b),
    rune: key(b),
    source: b.layer,
    pick: b.pickRate ?? null,
  };
}
const dot = (a, b) =>
  Object.entries(a).reduce((s, [k, v]) => s + v * (b[k] ?? 0), 0);
// Nota 0–5 (off-meta/interessante); null/ausente = sem nota ou tombstone.
const voteStars = (v) => v.stars ?? (v.half_stars != null ? v.half_stars / 2 : null);
export function fit(votes) {
  const active = votes.filter((v) => voteStars(v) != null && v.x && Number.isFinite(v.base));
  const counts = new Map();
  for (const v of active) counts.set(v.family, (counts.get(v.family) || 0) + 1);
  const rows = active.map((v) => ({
    ...v,
    w: 1 / counts.get(v.family),
    y: voteStars(v) / 5 - v.base, // alvo normalizado 0..1
  }));
  const m = counts.size,
    coef = {};
  let intercept = 0;
  for (let i = 0; i < 60 && m; i++) {
    intercept = rows.reduce((s, r) => s + r.w * (r.y - dot(r.x, coef)), 0) / m;
    const gradient = {};
    for (const r of rows) {
      const error = r.w * (r.y - intercept - dot(r.x, coef));
      for (const [k, v] of Object.entries(r.x))
        gradient[k] = (gradient[k] ?? 0) + error * v;
    }
    for (const [k, v] of Object.entries(gradient))
      coef[k] = ((coef[k] ?? 0) * 5 * m + v) / (params.ridge + 5 * m);
  }
  return (row) => {
    const residual = intercept + dot(row.x, coef);
    const raw = row.base + ((params.transfer * m) / (m + 20)) * residual;
    const personal = Number.isFinite(raw) ? clamp(raw) : clamp(row.base ?? 0);
    const preferences = Object.keys(row.x)
      .filter((k) => coef[k] > 0)
      .sort((a, b) => coef[b] - coef[a])
      .slice(0, 3);
    return { ...row, personal, preferences, m };
  };
}
const similarity = (a, b) =>
  dot(a.x, b.x) / Math.sqrt(dot(a.x, a.x) * dot(b.x, b.x));
function tie(seed, id) {
  let h = 2166136261;
  for (const ch of seed + id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
// Recalcula o score de uma linha já descrita sob outra configuração de
// pesos, sem mutar a linha original nem o estado global. Reaproveita os
// sinais ajustados (contribuição/peso atual) e a mesma renormalização de
// score(): com todos os sinais conhecidos e sem concentração, o delta do
// piloto é exatamente 0,05 × (B − L) — 5 × (B − L) pontos na escala 0–100.
export function rescore(row, config) {
  const w = resolveWeights(config);
  const adjusted = {};
  for (const [k, signal] of Object.entries(row.signals || {})) {
    if (signal == null) { adjusted[k] = null; continue; }
    const prior = row.contributions?.[k];
    adjusted[k] = prior != null && weights[k] ? prior / weights[k] : signal;
  }
  const known = Object.entries(w).filter(([k]) => adjusted[k] != null);
  const knownWeight = known.reduce((sum, [, weight]) => sum + weight, 0);
  const contributions = Object.fromEntries(
    Object.entries(w).map(([k, weight]) => [k, adjusted[k] == null ? null : weight * adjusted[k]]),
  );
  const renormalized = knownWeight > 0
    ? known.reduce((sum, [k]) => sum + contributions[k], 0) / knownWeight
    : 0.5;
  const base = 0.5 + (renormalized - 0.5) * Math.sqrt(knownWeight);
  return {
    ...row,
    contributions,
    knownWeight,
    partial: knownWeight < 0.999,
    base,
    weightsName: typeof config === "string" ? config : "custom",
  };
}
export function rank(rows, votes, options = {}) {
  // Pesos do piloto são opt-in experimental; sem options.weights o
  // ranking é exatamente o padrão atual.
  if (options.weights && options.weights !== "current")
    rows = rows.map((row) => rescore(row, options.weights));
  const candidates = rows.filter(row => (row.eligible ?? row.ready) && (row.signals.B == null || row.signals.B > 0))
    .map(row => ({ ...row, rankingScore: clamp(row.base - row.sample.penalty) }));
  if (options.objective) {
    const families = new Set();
    const perChampion = new Map();
    return candidates
      .sort((a,b) => b.rankingScore - a.rankingScore || a.id.localeCompare(b.id, "en"))
      .filter(row => {
        if (families.has(row.family)) return false;
        if ((perChampion.get(row.champion) || 0) >= 2) return false;
        families.add(row.family);
        perChampion.set(row.champion, (perChampion.get(row.champion) || 0) + 1);
        return true;
      })
      .slice(0, options.limit ?? 10)
      .map(row => ({...row, reason: "Pontuação ajustada pela amostra · " + row.region}));
  }
  const predict = fit(votes),
    selected = [],
    seen = new Set(),
    loved = votes.filter((v) => voteStars(v) >= 4);
  // Aversão: famílias parecidas com notas 0–1 (totalmente META/nada
  // interessante) saem das recomendações. Nota 2 não bane: é sinal fraco
  // que a regressão já aprende sem excluir a família inteira.
  const low = new Set(
    votes.filter((v) => voteStars(v) != null && voteStars(v) <= 1).map((v) => v.family),
  );
  if (options.loved && !loved.length) return [];
  const ratedIds = new Set(votes.filter((v) => voteStars(v) != null).map((v) => v.id).filter(Boolean));
  const excludeRated = options.excludeRated ?? !options.strange;
  const pool = candidates
    .filter(
      (r) =>
        !low.has(r.family) &&
        (!excludeRated || !ratedIds.has(r.id)) &&
        (!options.loved || !loved.some((v) => v.family === r.family)),
    )
    .map(predict);
  while (selected.length < (options.limit ?? 10)) {
    const explore = selected.length % 5 === 4;
    let best = null;
    const perChampion = new Map();
    for (const row of selected) perChampion.set(row.champion, (perChampion.get(row.champion) || 0) + 1);
    for (const row of pool) {
      if (seen.has(row.family)) continue;
      if ((perChampion.get(row.champion) || 0) >= 2) continue;
      const sim = Math.max(
        0,
        ...selected.map((other) => similarity(row, other)),
      );
      const affinity = Math.max(
        0,
        ...loved.map((other) => similarity(row, other)),
      );
      const priority = options.loved
        ? affinity
        : options.strange
          ? (row.signals.B ?? 0.5)
          : row.personal;
      const utility = (explore ? 1 - sim : priority - params.diversity * sim) - row.sample.penalty;
      const random = tie(options.seed ?? "1", row.id);
      if (
        !best ||
        utility > best.utility ||
        (utility === best.utility && random > best.random)
      )
        best = { ...row, utility, random, explore, sim, affinity };
    }
    if (!best) break;
    seen.add(best.family);
    best.reason = [
      best.explore
        ? "Exploração diversa"
        : options.loved
          ? "Afinidade com builds off-meta/interessantes de 4+ estrelas"
          : options.strange
            ? "Distância da META"
            : "Off-meta/interessante estimado",
      best.peak,
      best.region,
      ...best.preferences,
    ].join(" · ");
    selected.push(best);
  }
  return selected;
}
