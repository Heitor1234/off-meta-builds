// POST {batch_id?, events:[...]} (Bearer token de sync) -> grava lote novo
// com eventos vindos do Muse (origin preservada, normalmente "muse").
// Idempotente: mesmo lote cai no mesmo pathname; event_id repetido entre
// lotes é deduplicado na leitura/derivação.
import { json, locked, unauthorized, readJsonBody, requireStore, batchIdFrom } from "../_lib/http.js";
import { bearerToken, verifySecret } from "../_lib/auth.js";
import { validateBatch, RatingValidationError } from "../../ratings-core.js";

export const config = { runtime: "nodejs" };

export async function POST(request) {
  const { store, env, response } = requireStore();
  if (response) return response;
  if (!env.syncTokenHash) return locked();
  if (!verifySecret(bearerToken(request), env.syncTokenHash)) return unauthorized();
  const { body, response: bodyError } = await readJsonBody(request);
  if (bodyError) return bodyError;
  let batch;
  try {
    batch = validateBatch(body, { defaultOrigin: "muse" });
  } catch (error) {
    if (error instanceof RatingValidationError) return json({ error: error.message }, 400);
    throw error;
  }
  if (!batch.valid.length) {
    return json({ accepted: [], duplicates: [], rejected: batch.rejected, cursor: null });
  }
  const written = await store.writeBatch(batch.valid, batchIdFrom(body));
  return json({
    accepted: written.duplicate ? [] : batch.valid.map((e) => ({ event_id: e.event_id })),
    duplicates: written.duplicate ? batch.valid.map((e) => ({ event_id: e.event_id })) : [],
    rejected: batch.rejected,
    batch_id: written.batch_id,
    cursor: written.pathname,
  });
}
