import usage from "./route-rates.json" with { type: "json" };
import { weights, params } from "./weights.js";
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
const key = (b) => b.runes?.primaryIds[0] ?? b.keystoneOnly?.keystoneId;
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
  const size = games == null ? 1 : clamp(games / params.minimum);
  const diversity = players == null ? 1 : clamp(players / params.players);
  const balance = share > 0 ? Math.min(1, params.share / share) : 1;
  const penalty = params.smallSamplePenalty * (1 - size) +
    params.concentratedSamplePenalty * (1 - Math.min(diversity, balance));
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
  const R = groups.every((x) => x == null)
    ? null
    : groups.reduce((sum, x, i) => sum + (x ?? 0.5) * [0.65, 0.2, 0.15][i], 0);
  const B = buildDifference(b, meta);
  const signals = {
    R,
    B,
    L: e.routeShare == null ? null : 1 - e.routeShare,
    C: e.championRarity ?? null,
    E: effectiveness(e.wins, e.games, e.baseline),
    P: distinctivePeak(e.peak),
  };
  const shrink = e.share ? Math.min(1, params.share / e.share) : 1;
  const contributions = Object.fromEntries(
    Object.entries(weights).map(([k, w]) => [
      k,
      w * (0.5 + shrink * ((signals[k] ?? 0.5) - 0.5)),
    ]),
  );
  const base = Object.values(contributions).reduce((a, b) => a + b, 0);
  const interval =
    b.play && b.winRate != null
      ? wilson(Math.round(b.play * b.winRate), b.play)
      : null;
  return {
    signals,
    contributions,
    base,
    interval,
    sample: sampleQuality(e.games ?? b.play, e.players, e.share),
    groups,
    confidence:
      e.games >= params.minimum &&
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
    x[k] = (v ?? 0.5) * (k === "C" ? 0.05 : 1);
  }
  return {
    ...result,
    x,
    peak,
    early,
    family: family(b),
    build_version_id: version(b, index.meta.patch),
    ready: ready(b, index.catalog),
    name: b.name,
    id: b.id,
    position: b.position,
    champion: b.championKey,
    style: b.concept,
    wr: b.winRate,
  };
}
const dot = (a, b) =>
  Object.entries(a).reduce((s, [k, v]) => s + v * (b[k] ?? 0), 0);
export function fit(votes) {
  const active = votes.filter((v) => v.half_stars);
  const counts = new Map();
  for (const v of active) counts.set(v.family, (counts.get(v.family) || 0) + 1);
  const rows = active.map((v) => ({
    ...v,
    w: 1 / counts.get(v.family),
    y: (v.half_stars - 1) / 9 - v.base,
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
      coef[k] = (coef[k] * 5 * m + v) / (params.ridge + 5 * m);
  }
  return (row) => {
    const residual = intercept + dot(row.x, coef);
    const personal = clamp(
      row.base + ((params.transfer * m) / (m + 20)) * residual,
    );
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
export function rank(rows, votes, options = {}) {
  const candidates = rows.filter(row => row.ready && row.signals.B > 0)
    .map(row => ({ ...row, rankingScore: clamp(row.base - row.sample.penalty) }));
  if (options.objective) {
    const families = new Set();
    return candidates
      .sort((a,b) => b.rankingScore - a.rankingScore || a.id.localeCompare(b.id, "en"))
      .filter(row => {
        if (families.has(row.family)) return false;
        families.add(row.family);
        return true;
      })
      .slice(0, options.limit ?? 10)
      .map(row => ({...row, reason: "Pontuação ajustada pela amostra · " + row.region}));
  }
  const predict = fit(votes),
    selected = [],
    seen = new Set(),
    loved = votes.filter((v) => v.half_stars >= 8);
  const low = new Set(
    votes.filter((v) => v.half_stars && v.half_stars <= 4).map((v) => v.family),
  );
  if (options.loved && !loved.length) return [];
  const pool = candidates
    .filter(
      (r) =>
        !low.has(r.family) &&
        (!options.loved || !loved.some((v) => v.family === r.family)),
    )
    .map(predict);
  while (selected.length < (options.limit ?? 10)) {
    const explore = selected.length % 5 === 4;
    let best = null;
    for (const row of pool) {
      if (seen.has(row.family)) continue;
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
          ? "Afinidade com favoritas de 4+ estrelas"
          : options.strange
            ? "Distância da META"
            : "Diversão estimada",
      best.peak,
      best.region,
      ...best.preferences,
    ].join(" · ");
    selected.push(best);
  }
  return selected;
}
