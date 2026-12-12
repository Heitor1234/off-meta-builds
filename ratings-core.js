// Formato canônico de eventos de avaliação, compartilhado entre o front,
// as funções /api (Vercel) e o serviço local. O Muse é o banco autoritativo;
// a Vercel sincroniza por event_id UUID idempotente. Semântica das notas
// (Heitor): estrelas inteiras 0–5 = quão off-meta e interessante a build é
// (5 = muito off-meta e interessante; 0 = totalmente META ou nada
// interessante). 0 é nota válida; null é só remoção (tombstone), e sem
// nota é a ausência de voto. half_stars = stars*2 (0–10) é derivado.

export const TAG_ALLOWLIST = [
  "divertida", "forte", "meme", "facil", "dificil", "quero-testar",
  "ja-joguei", "nao-joguei-ainda", "explosão", "imortalidade",
  "mobilidade", "controle", "surpresa", "demorada", "frustrante",
];
export const POSITIONS = ["top", "jungle", "mid", "adc", "support"];
export const LAYERS = ["meta", "meta-variant", "statistical", "keystone", "curadoria", "vinylol", "mylon"];
export const ORIGINS = ["vercel", "muse", "import", "local"];
export const OUTCOMES = ["vitoria", "derrota", "nao-joguei", "nao-informar"];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUILD_ID_RE = /^[A-Za-z0-9][A-Za-z0-9:_\-.]{2,299}$/;
const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9_\-.]{0,99}$/;

export class RatingValidationError extends Error {
  constructor(message) {
    super(message);
    this.code = "invalid_event";
  }
}
const fail = (m) => { throw new RatingValidationError(m); };

export function canonicalKey(buildId, layer) {
  if (["vinylol", "mylon", "curadoria"].includes(layer)) {
    const suffix = POSITIONS.find((p) => buildId.endsWith(":" + p));
    if (suffix) return buildId.slice(0, -(suffix.length + 1));
  }
  return buildId;
}

export function keystoneIdOf(build) {
  const fromRunes = build?.runes?.primaryIds?.[0];
  if (fromRunes) return fromRunes;
  if (build?.keystoneOnly?.keystoneId) return build.keystoneOnly.keystoneId;
  if (build?.visualReading?.keystoneRuneId) return build.visualReading.keystoneRuneId;
  return null;
}

export function hasItems(build) {
  return Boolean(build?.fullIds?.length || build?.coreIds?.length);
}
// Regra do Heitor: disponível = itens + runa principal presentes.
export function isAvailable(build) {
  return hasItems(build) && keystoneIdOf(build) != null;
}

// Hash determinístico (cyrb53 duplo) do conteúdo avaliado. Não é
// criptográfico: serve para detectar "você avaliou uma versão anterior".
export function fingerprintOf(parts) {
  const text = parts.map((p) => (Array.isArray(p) ? p.join("-") : p ?? "")).join("|");
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

export function snapshotFromBuild(build, { patch, championName = null, championTags = null } = {}) {
  const keystoneId = keystoneIdOf(build);
  const snapshot = {
    patch: patch ?? null,
    championKey: build.championKey,
    championName,
    championTags,
    position: build.position ?? null,
    category: build.category,
    layer: build.layer,
    name: build.name,
    concept: build.concept ?? null,
    conceptLabel: build.conceptLabel ?? null,
    sourceLabel: build.sourceLabel ?? null,
    sourceUrl: build.sourceUrl ?? null,
    coreIds: build.coreIds ?? [],
    fullIds: build.fullIds ?? [],
    bootsId: build.bootsId ?? null,
    starters: build.starters ?? null,
    situationalIds: build.situationalIds ?? [],
    keystoneId,
    runes: build.runes ?? null,
    keystoneOnly: build.keystoneOnly ?? null,
    spells: build.spells ?? null,
    skillOrder: build.skillOrder ?? null,
    effectiveness: build.effectiveness ?? null,
    lowChance: Boolean(build.lowChance),
    winRate: build.winRate ?? null,
    play: build.play ?? null,
    pickRate: build.pickRate ?? null,
    requiredTrio: build.requiredTrio ?? null,
  };
  const fingerprint = fingerprintOf([
    snapshot.championKey, snapshot.position, snapshot.category, snapshot.layer,
    snapshot.concept, snapshot.coreIds, snapshot.fullIds, snapshot.bootsId,
    snapshot.keystoneId, snapshot.spells, snapshot.patch,
  ]);
  return { snapshot, fingerprint };
}

export function outcomeFromWin(win) {
  return win === true ? "vitoria" : win === false ? "derrota" : "nao-informar";
}

function cleanTags(tags) {
  if (tags == null) return [];
  if (!Array.isArray(tags) || tags.length > TAG_ALLOWLIST.length) fail("tags inválidas");
  const out = [];
  for (const tag of tags) {
    if (typeof tag !== "string" || !TAG_ALLOWLIST.includes(tag)) fail(`tag não permitida: ${tag}`);
    if (!out.includes(tag)) out.push(tag);
  }
  return out;
}

function cleanSnapshot(snapshot, required) {
  if (snapshot == null) {
    if (required) fail("snapshot obrigatório");
    return null;
  }
  if (typeof snapshot !== "object" || Array.isArray(snapshot)) fail("snapshot inválido");
  const json = JSON.stringify(snapshot);
  if (json.length > 20000) fail("snapshot grande demais");
  return JSON.parse(json);
}

// Valida e normaliza um evento. Lança RatingValidationError.
export function validateEvent(input, { now = Date.now(), defaultOrigin = "vercel" } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("evento inválido");
  const e = input;
  if (typeof e.event_id !== "string" || !UUID_RE.test(e.event_id)) fail("event_id deve ser UUID");
  if (typeof e.build_id !== "string" || !BUILD_ID_RE.test(e.build_id)) fail("build_id malformado");
  const stars = e.stars ?? null;
  if (stars !== null && (!Number.isInteger(stars) || stars < 0 || stars > 5)) {
    fail("stars deve ser inteiro de 0 a 5 ou null (remoção)");
  }
  if (e.half_stars != null &&
      (!Number.isInteger(e.half_stars) || e.half_stars < 0 || e.half_stars > 10 ||
       stars === null || e.half_stars !== stars * 2)) {
    fail("half_stars deve ser inteiro de 0 a 10 igual a stars*2");
  }
  const type = stars === null ? "remove" : "set";
  if (e.type != null && e.type !== type) fail("type inconsistente com stars");
  const layer = e.layer ?? e.snapshot?.layer ?? null;
  if (layer !== null && !LAYERS.includes(layer)) fail("layer inválida");
  const category = e.category ?? e.snapshot?.category ?? null;
  if (category !== null && !["meta", "offmeta"].includes(category)) fail("category inválida");
  const position = e.position ?? e.snapshot?.position ?? null;
  if (position !== null && !POSITIONS.includes(position)) fail("position inválida");
  const championKey = e.champion_key ?? e.snapshot?.championKey ?? null;
  if (championKey !== null && (typeof championKey !== "string" || !KEY_RE.test(championKey))) {
    fail("champion_key inválida");
  }
  const win = e.win ?? null;
  if (win !== null && typeof win !== "boolean") fail("win deve ser booleano ou null");
  let outcome = e.outcome ?? null;
  if (outcome !== null && !OUTCOMES.includes(outcome)) fail("outcome inválido");
  if (outcome === null) outcome = outcomeFromWin(win);
  if (win === true && outcome !== "vitoria") fail("win/outcome inconsistentes");
  if (win === false && outcome !== "derrota") fail("win/outcome inconsistentes");
  const origin = e.origin ?? defaultOrigin;
  if (!ORIGINS.includes(origin)) fail("origin inválida");
  const clientTsRaw = e.client_ts ?? e.client_created_at ?? null;
  const clientTs = clientTsRaw ? Date.parse(clientTsRaw) : now;
  if (!Number.isFinite(clientTs)) fail("client_ts inválido");
  if (clientTs < Date.UTC(2020, 0, 1) || clientTs > now + 7 * 86400000) fail("client_ts fora do intervalo são");
  const revision = e.revision ?? null;
  if (revision !== null && (!Number.isInteger(revision) || revision < 0 || revision > 1e9)) {
    fail("revision inválida");
  }
  const snapshot = cleanSnapshot(e.snapshot, type === "set");
  let fingerprint = e.fingerprint ?? e.build_fingerprint ?? null;
  if (fingerprint !== null && (typeof fingerprint !== "string" || !/^[A-Za-z0-9_\-]{8,128}$/.test(fingerprint))) {
    fail("fingerprint inválido");
  }
  if (!fingerprint && snapshot) {
    fingerprint = fingerprintOf([
      snapshot.championKey, snapshot.position, snapshot.category, snapshot.layer,
      snapshot.concept, snapshot.coreIds, snapshot.fullIds, snapshot.bootsId,
      snapshot.keystoneId, snapshot.spells, snapshot.patch,
    ]);
  }
  const buildName = e.build_name ?? snapshot?.name ?? null;
  if (buildName !== null && (typeof buildName !== "string" || buildName.length > 300)) fail("build_name inválido");
  const patch = e.patch ?? snapshot?.patch ?? null;
  if (patch !== null && (typeof patch !== "string" || patch.length > 32)) fail("patch inválido");
  return {
    event_id: e.event_id.toLowerCase(),
    build_id: e.build_id,
    canonical_key: typeof e.canonical_key === "string" && e.canonical_key.length <= 300
      ? e.canonical_key
      : canonicalKey(e.build_id, layer),
    champion_key: championKey,
    position,
    category,
    layer,
    build_name: buildName,
    type,
    stars,
    half_stars: stars === null ? null : stars * 2,
    tags: cleanTags(e.tags),
    win,
    outcome,
    origin,
    client_ts: new Date(clientTs).toISOString(),
    revision,
    snapshot,
    fingerprint,
    patch,
  };
}

export const MAX_BATCH_EVENTS = 100;
export const MAX_PAYLOAD_BYTES = 512 * 1024;

export function validateBatch(body, options = {}) {
  const events = Array.isArray(body) ? body : body?.events;
  if (!Array.isArray(events)) fail("corpo deve ser {events: [...]}");
  if (events.length > MAX_BATCH_EVENTS) fail(`lote acima de ${MAX_BATCH_EVENTS} eventos`);
  const valid = [], rejected = [];
  for (const raw of events) {
    try {
      valid.push(validateEvent(raw, options));
    } catch (error) {
      rejected.push({ event_id: typeof raw?.event_id === "string" ? raw.event_id : null, error: error.message });
    }
  }
  return { valid, rejected };
}
