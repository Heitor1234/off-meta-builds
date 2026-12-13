import { DatabaseSync } from "node:sqlite";
import { readFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { describe, rank } from "./engine.js";
import { experiment } from "./experiment.js";
import { snapshotFromBuild, canonicalKey, TAG_ALLOWLIST } from "./ratings-core.js";
const read = (file) =>
  JSON.parse(
    readFileSync(new URL("./data/" + file + ".json", import.meta.url)),
  );
export const index = read("index");
const root = process.env.OFF_META_DIR || join(homedir(), ".off-meta");
mkdirSync(root, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(join(root, "profile.sqlite"));
db.exec(`PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,build TEXT,revision INT,payload TEXT,snapshot TEXT,created TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(build,revision));`);
const builds = new Map(),
  rows = [],
  refs = new Map();
for (const { key } of index.champions) {
  const data = read("champions/" + key);
  for (const combo of [...data.combos, { builds: data.creatorBuilds }]) {
    const meta = combo.builds.filter((b) => b.category === "meta");
    for (const b of combo.builds) {
      const row = describe(b, meta, index);
      builds.set(row.build_version_id, { b, row });
      builds.set(b.id, { b, row });
      refs.set(b.id, meta);
      rows.push(row);
    }
  }
}
const id = z.string().min(1).max(300);
const target = { build_version_id: id };
const action = {
  ...target,
  event_id: id,
  expected_revision: z.number().int().nonnegative(),
};
const query = {
  champion: id.optional(),
  position: z.enum(["top", "jungle", "mid", "adc", "support"]).optional(),
  style: id.optional(),
  patch: id.optional(),
  early: z.boolean().optional(),
  strange: z.boolean().optional(),
  loved: z.boolean().optional(),
  objective: z.boolean().optional(),
  // Modelos experimentais opt-in; padrão = current (Gabinete/Pra você).
  // objective:true tem precedência e ignora o modelo.
  model: z.enum(["current", "mechanical", "feed", "feedNoPick"]).default("current"),
  // Pesos do Gabinete: current = padrão; pilot = experimental opt-in
  // (B 44,5% / L 9,5%; comparação em docs/PESOS-PILOTO.md, não promovido).
  weights: z.enum(["current", "pilot"]).default("current"),
  seed: id.default("1"),
  limit: z.number().int().min(1).max(50).default(10),
  offset: z.number().int().nonnegative().default(0),
};
export const schemas = {
  search_builds: {
    ...query,
    creator: z.enum(["mylon", "vinylol"]).optional(),
    ready: z.boolean().optional(),
  },
  recommend_builds: query,
  get_build: target,
  compare_meta: target,
  explain_score: target,
  list_ratings: {},
  list_interests: {},
  get_coverage: {},
  // Interesse OFF-META: estrelas inteiras 0–5 (5 = muito off-meta e
  // interessante; 0 = totalmente META/nada interessante). É a nota
  // histórica do Heitor; remoção é ferramenta separada.
  set_interest: {
    ...action,
    stars: z.number().int().min(0).max(5),
    tags: z.array(z.enum(TAG_ALLOWLIST)).max(TAG_ALLOWLIST.length).optional(),
    victory: z.boolean().optional(),
    outcome: z.enum(["vitoria", "derrota", "nao-joguei", "nao-informar"]).optional(),
    snapshot: z.record(z.string(), z.unknown()).optional(),
    fingerprint: id.optional(),
    client_ts: id.optional(),
  },
  remove_interest: {
    ...action,
    stars: z.null().optional(),
    tags: z.array(z.enum(TAG_ALLOWLIST)).max(TAG_ALLOWLIST.length).optional(),
    outcome: z.enum(["vitoria", "derrota", "nao-joguei", "nao-informar"]).optional(),
    snapshot: z.record(z.string(), z.unknown()).optional(),
    fingerprint: id.optional(),
    client_ts: id.optional(),
  },
  // Diversão pós-jogo: nota separada, half_stars 1–10 (0,5–5,0 em meios
  // pontos), tags/resultado/vitória opcionais, revisão própria.
  set_rating: {
    ...action,
    half_stars: z.number().int().min(1).max(10),
    tags: z.array(z.enum(TAG_ALLOWLIST)).max(TAG_ALLOWLIST.length).optional(),
    victory: z.boolean().optional(),
    outcome: z.enum(["vitoria", "derrota", "nao-joguei", "nao-informar"]).optional(),
    snapshot: z.record(z.string(), z.unknown()).optional(),
    fingerprint: id.optional(),
    client_ts: id.optional(),
  },
  remove_rating: {
    ...action,
    half_stars: z.null().optional(),
    tags: z.array(z.enum(TAG_ALLOWLIST)).max(TAG_ALLOWLIST.length).optional(),
    outcome: z.enum(["vitoria", "derrota", "nao-joguei", "nao-informar"]).optional(),
    snapshot: z.record(z.string(), z.unknown()).optional(),
    fingerprint: id.optional(),
    client_ts: id.optional(),
  },
};
function lookup(key) {
  const entry = builds.get(key);
  if (!entry) throw Error("Versão desconhecida");
  return entry;
}
// Chave no SQLite por tipo de nota: "interest:<versão>" e "fun:<versão>".
// Eventos locais antigos (chave pura, sem kind) são interesse histórico e
// continuam lidos como tal; nada é migrado nem apagado.
const kindOfSnapshot = (snap) => (snap?.kind === "fun" ? "fun" : "interest");
function currentByKind() {
  const rows = db
    .prepare("SELECT build, snapshot FROM events ORDER BY rowid")
    .all()
    .map((r) => ({ build: r.build, snap: JSON.parse(r.snapshot) }));
  const latest = new Map();
  for (const { build, snap } of rows) {
    const kind = kindOfSnapshot(snap);
    const versionId = snap.build_version_id || build.replace(/^(interest|fun):/, "");
    latest.set(kind + ":" + versionId, { ...snap, kind, build_version_id: versionId });
  }
  return {
    interest: [...latest.values()].filter((v) => v.kind === "interest"),
    fun: [...latest.values()].filter((v) => v.kind === "fun"),
  };
}
// Interesse atual (inclui tombstones com stars null; quem consome filtra).
export function ratings() {
  return currentByKind().interest;
}
export function funRatings() {
  return currentByKind().fun;
}
function vote(args, row, kind) {
  const payload = JSON.stringify({ ...args, kind });
  const buildKey = kind + ":" + row.build_version_id;
  db.exec("BEGIN IMMEDIATE");
  try {
    const prior = db
      .prepare("SELECT * FROM events WHERE id=?")
      .get(args.event_id);
    if (prior && prior.payload !== payload) throw Error("Conflito de evento");
    // Revisão independente por tipo; eventos legados de interesse (chave
    // pura) contam para a revisão do interesse.
    const revisionRow = db
      .prepare(
        kind === "interest"
          ? "SELECT max(revision) AS rev FROM events WHERE build IN (?, ?)"
          : "SELECT max(revision) AS rev FROM events WHERE build=?",
      )
      .get(...(kind === "interest" ? [buildKey, row.build_version_id] : [buildKey]));
    const revision = revisionRow.rev ?? 0;
    if (!prior && args.expected_revision !== revision)
      throw Error("Conflito de revisão. Releia as notas.");
    const entry = lookup(row.build_version_id);
    const built = snapshotFromBuild(entry.b, { patch: index.meta.patch });
    const halfStars =
      kind === "fun"
        ? (args.half_stars ?? null)
        : args.stars == null
          ? null
          : args.stars * 2;
    const stars =
      kind === "fun" ? (halfStars === null ? null : halfStars / 2) : (args.stars ?? null);
    const snapshot = {
      ...row,
      build_id: entry.b.id,
      canonical_key: canonicalKey(entry.b.id, entry.b.layer),
      champion_key: entry.b.championKey,
      position: entry.b.position ?? null,
      category: entry.b.category,
      layer: entry.b.layer,
      build_name: entry.b.name,
      build_version_id: row.build_version_id,
      event_id: args.event_id,
      kind,
      type: stars === null ? "remove" : "set",
      stars,
      half_stars: halfStars,
      tags: args.tags ?? [],
      win: args.victory ?? null,
      outcome: args.outcome ?? (args.victory === true ? "vitoria" : args.victory === false ? "derrota" : "nao-informar"),
      origin: "local",
      client_ts: args.client_ts ?? new Date().toISOString(),
      created_at: new Date().toISOString(),
      patch: index.meta.patch,
      snapshot: args.snapshot ?? built.snapshot,
      fingerprint: args.fingerprint ?? built.fingerprint,
      revision: revision + 1,
    };
    if (!prior)
      db.prepare(
        "INSERT INTO events(id,build,revision,payload,snapshot) VALUES(?,?,?,?,?)",
      ).run(
        args.event_id,
        buildKey,
        revision + 1,
        payload,
        JSON.stringify(snapshot),
      );
    db.exec("COMMIT");
    return prior ? JSON.parse(prior.snapshot) : snapshot;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
// Histórico de interesse resolvido em linhas do catálogo, para os modelos.
function interestHistory() {
  return ratings()
    .filter((v) => v.stars != null)
    .map((v) => {
      const entry = builds.get(v.build_version_id) || builds.get(v.build_id);
      if (!entry) return null;
      return { ...entry.row, interest: v.stars };
    })
    .filter(Boolean);
}
function matches(r, q) {
  return (
    (!q.champion || r.champion.toLowerCase() === q.champion.toLowerCase()) &&
    (!q.position || q.position === r.position) &&
    (!q.style || q.style === r.style) &&
    (!q.patch || q.patch === index.meta.patch) &&
    (!q.early || r.early) &&
    (q.ready == null || r.ready === q.ready) &&
    (!q.creator || lookup(r.id).b.layer === q.creator)
  );
}
export function invoke(name, input) {
  if (!Object.hasOwn(schemas, name)) throw Error("Ferramenta desconhecida");
  const q = z.strictObject(schemas[name]).parse(input);
  const entry = q.build_version_id ? lookup(q.build_version_id) : null;
  if (name === "get_coverage") return index.coverage;
  if (name === "list_ratings") return { ratings: funRatings() };
  if (name === "list_interests") return { ratings: ratings() };
  if (name === "get_build") {
    const { b } = entry;
    const source = {
      url: b.sourceUrl ?? null,
      excerpt: b.evidence ?? null,
      date: b.dateText || index.meta.collectedAt,
      patch: index.meta.patch,
      region: b.sourceLabel?.includes("globais") ? "global" : null,
      queue: null,
      elo: null,
      denominator: b.play ?? null,
      method: b.layer,
      coverage: b.requiredTrio,
      confidence: b.visualReading ?? null,
    };
    return { ...entry, source, patch: index.meta.patch };
  }
  if (name === "compare_meta")
    return { candidate: entry.b, meta: refs.get(entry.b.id) };
  if (name === "explain_score") return entry.row;
  if (name === "set_interest" || name === "remove_interest")
    return vote(q, entry.row, "interest");
  if (name === "set_rating" || name === "remove_rating")
    return vote(q, entry.row, "fun");
  if (name === "search_builds")
    return {
      results: rows
        .filter((r) => matches(r, q))
        .slice(q.offset, q.offset + q.limit),
    };
  if (name === "recommend_builds") {
    const pool = rows.filter(
      (r) => matches(r, q) && lookup(r.id).b.category === "offmeta",
    );
    // Objetivo (Gabinete) tem precedência; modelo experimental é opt-in e
    // inclui incompletas rotuladas, fora do ranking padrão.
    if (!q.objective && q.model && q.model !== "current") {
      const results = experiment(pool, interestHistory(), {
        model: q.model,
        limit: q.limit,
      }).slice(q.offset, q.offset + q.limit);
      return { results, model: q.model, experimental: true };
    }
    const results = rank(pool, ratings(), q);
    return {
      results,
      model: "current",
      weights: q.weights,
      experimental: q.weights === "pilot",
    };
  }
  throw Error("Ferramenta desconhecida");
}
