// Armazenamento das avaliações no site: Vercel Blob PRIVADO, lotes
// imutáveis append-only em ratings/batches/<timestamp>-<batch_id>.json
// (access private, allowOverwrite false). Retry do mesmo lote = blob já
// existe = sucesso idempotente. Não há state.json atualizado a cada voto:
// o estado atual é derivado lendo os lotes (list + get, operações simples)
// com cache em memória da instância — só lotes novos são baixados.
//
// Env: BLOB_READ_WRITE_TOKEN (criada pela Vercel ao conectar a store; o SDK
// lê esse nome por padrão) ou BLOB_STORE_ID + OIDC. Sem env/Blob, a API
// responde 503 {error:"locked"} — preview nunca escreve no banco real.
import { put, list, get } from "@vercel/blob";
import { createHash } from "node:crypto";

export const BATCH_PREFIX = "ratings/batches/";

export function getEnv() {
  return {
    blobToken: process.env.BLOB_READ_WRITE_TOKEN || null,
    blobStoreId: process.env.BLOB_STORE_ID || null,
    codeHash: process.env.RATINGS_CODE_HASH || null,
    sessionSecret: process.env.RATINGS_SESSION_SECRET || null,
    syncTokenHash: process.env.RATINGS_SYNC_TOKEN_HASH || null,
  };
}
export function blobConfigured(env = getEnv()) {
  return Boolean(env.blobToken || env.blobStoreId);
}

function batchTimestamp(events) {
  const earliest = events.reduce(
    (min, e) => Math.min(min, Date.parse(e.client_ts) || Date.now()),
    Date.now(),
  );
  return new Date(earliest).toISOString().replace(/[-:]/g, "").replace(".", "");
}
export function batchPathname(events, batchId) {
  return `${BATCH_PREFIX}${batchTimestamp(events)}-${batchId}.json`;
}
// Sem batch_id do cliente, deriva um determinístico dos event_ids:
// reenviar o mesmo lote cai no mesmo pathname e vira duplicado idempotente.
export function deriveBatchId(events) {
  const hash = createHash("sha256")
    .update(events.map((e) => e.event_id).sort().join(","))
    .digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`;
}

const isAlreadyExists = (error) =>
  /already exists|allowOverwrite|overwrite/i.test(error?.message || "");

// Deriva o voto atual por build E por tipo de nota (interesse × diversão
// pós-jogo são séries independentes: tombstone de um não apaga o outro).
// Dedupe por event_id, last-writer-wins por client_ts com desempate por
// event_id, remoção = tombstone que não ressuscita com evento antigo.
// Evento antigo sem kind conta como interesse.
export function deriveCurrentByKind(events) {
  const seen = new Set();
  const byKey = new Map();
  for (const event of events) {
    if (seen.has(event.event_id)) continue;
    seen.add(event.event_id);
    const kind = event.kind === "fun" ? "fun" : "interest";
    const key = kind + ":" + event.build_id;
    const listForKey = byKey.get(key) || [];
    listForKey.push(event);
    byKey.set(key, listForKey);
  }
  const current = { interest: {}, fun: {} };
  for (const [key, keyEvents] of byKey) {
    const kind = key.slice(0, key.indexOf(":"));
    const buildId = key.slice(key.indexOf(":") + 1);
    const winner = [...keyEvents].sort((a, b) =>
      a.client_ts === b.client_ts
        ? a.event_id.localeCompare(b.event_id)
        : a.client_ts.localeCompare(b.client_ts),
    ).at(-1);
    if (winner.stars == null) continue; // tombstone (0 é nota válida)
    current[kind][buildId] = {
      build_id: buildId,
      event_id: winner.event_id,
      canonical_key: winner.canonical_key,
      champion_key: winner.champion_key,
      position: winner.position,
      category: winner.category,
      layer: winner.layer,
      build_name: winner.build_name,
      kind,
      stars: winner.stars,
      half_stars: winner.half_stars,
      tags: winner.tags,
      win: winner.win,
      outcome: winner.outcome,
      origin: winner.origin,
      client_ts: winner.client_ts,
      updated_at: winner.client_ts,
      revision: keyEvents.length,
      snapshot: winner.snapshot,
      fingerprint: winner.fingerprint,
      patch: winner.patch,
    };
  }
  return current;
}

// Compatibilidade: o mapa histórico de votos atuais é o de interesse.
export function deriveCurrent(events) {
  return deriveCurrentByKind(events).interest;
}

export function createStore(blob = { put, list, get }, env = getEnv()) {
  const tokenOptions = env.blobToken ? { token: env.blobToken } : {};
  // Cache em memória da instância: pathname -> eventos do lote.
  const cache = new Map();
  let lastListAt = 0;
  let knownPathnames = [];

  async function listBatchPathnames() {
    const pathnames = [];
    let cursor;
    do {
      const page = await blob.list({
        prefix: BATCH_PREFIX,
        limit: 1000,
        cursor,
        ...tokenOptions,
      });
      for (const entry of page.blobs) {
        if (entry.pathname.endsWith(".json")) pathnames.push(entry.pathname);
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    pathnames.sort();
    knownPathnames = pathnames;
    lastListAt = Date.now();
    return pathnames;
  }

  async function readBatch(pathname) {
    if (cache.has(pathname)) return cache.get(pathname);
    const result = await blob.get(pathname, { access: "private", ...tokenOptions });
    if (!result) return [];
    const text = await new Response(result.stream).text();
    const parsed = JSON.parse(text);
    const events = Array.isArray(parsed) ? parsed : parsed.events || [];
    cache.set(pathname, events);
    return events;
  }

  // Lê lotes (todos, ou só os depois do cursor) reusando o cache.
  async function readBatches(sinceCursor = null) {
    const pathnames = await listBatchPathnames();
    const selected = sinceCursor
      ? pathnames.filter((p) => p > sinceCursor)
      : pathnames;
    const batches = [];
    for (const pathname of selected) {
      batches.push({ pathname, events: await readBatch(pathname) });
    }
    return { batches, cursor: pathnames.at(-1) || sinceCursor || null };
  }

  async function writeBatch(events, batchId) {
    const id = batchId || deriveBatchId(events);
    const pathname = batchPathname(events, id);
    try {
      await blob.put(pathname, JSON.stringify({
        batch_id: id,
        created_at: new Date().toISOString(),
        events,
      }), {
        access: "private",
        allowOverwrite: false,
        addRandomSuffix: false,
        contentType: "application/json",
        ...tokenOptions,
      });
      cache.set(pathname, events);
      if (!knownPathnames.includes(pathname)) {
        knownPathnames = [...knownPathnames, pathname].sort();
      }
      return { batch_id: id, pathname, duplicate: false };
    } catch (error) {
      if (isAlreadyExists(error)) {
        return { batch_id: id, pathname, duplicate: true };
      }
      throw error;
    }
  }

  return { listBatchPathnames, readBatches, writeBatch, deriveCurrent, deriveCurrentByKind, _cache: cache };
}

let sharedStore = null;
export function getStore() {
  const env = getEnv();
  if (!blobConfigured(env)) return null;
  if (!sharedStore) sharedStore = createStore({ put, list, get }, env);
  return sharedStore;
}
