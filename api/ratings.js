// GET (sessão) -> mapa atual derivado dos lotes + contagem + cursor.
// POST (sessão) {batch_id, events:[...]} -> grava UM lote imutável no Blob
// privado (retry do mesmo lote = duplicado idempotente), validação completa
// no servidor. Dedupe por event_id acontece na derivação/exportação.
import { json, locked, unauthorized, readJsonBody, requireStore, batchIdFrom } from "./_lib/http.js";
import { verifySession } from "./_lib/auth.js";
import { validateBatch, RatingValidationError } from "../ratings-core.js";

export const config = { runtime: "nodejs" };

function requireSession(request) {
  const { store, env, response } = requireStore();
  if (response) return { response };
  if (!env.sessionSecret) return { response: locked() };
  if (!verifySession(request.headers.get("cookie"), env.sessionSecret)) {
    return { response: unauthorized() };
  }
  return { store, env };
}

export async function GET(request) {
  const { store, response } = requireSession(request);
  if (response) return response;
  const { batches, cursor } = await store.readBatches();
  const byKind = store.deriveCurrentByKind(batches.flatMap((b) => b.events));
  // ratings/count seguem sendo o interesse (compatível); fun é a série
  // separada de diversão pós-jogo, com contador próprio.
  return json({
    ratings: byKind.interest,
    fun: byKind.fun,
    count: Object.keys(byKind.interest).length,
    counts: {
      interest: Object.keys(byKind.interest).length,
      fun: Object.keys(byKind.fun).length,
    },
    cursor,
  });
}

export async function POST(request) {
  const { store, response } = requireSession(request);
  if (response) return response;
  const { body, response: bodyError } = await readJsonBody(request);
  if (bodyError) return bodyError;
  let batch;
  try {
    batch = validateBatch(body, { defaultOrigin: "vercel" });
  } catch (error) {
    if (error instanceof RatingValidationError) return json({ error: error.message }, 400);
    throw error;
  }
  if (!batch.valid.length) {
    return json({ accepted: [], duplicates: [], rejected: batch.rejected, cursor: null });
  }
  const written = await store.writeBatch(batch.valid, batchIdFrom(body));
  const accepted = written.duplicate ? [] : batch.valid.map((e) => ({ event_id: e.event_id }));
  const duplicates = written.duplicate ? batch.valid.map((e) => ({ event_id: e.event_id })) : [];
  return json({
    accepted,
    duplicates,
    rejected: batch.rejected,
    batch_id: written.batch_id,
    cursor: written.pathname,
  });
}
