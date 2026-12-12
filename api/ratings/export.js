// GET ?since=<cursor> (Bearer token de sync, hash SHA-256 hex em
// RATINGS_SYNC_TOKEN_HASH) -> eventos dos lotes depois do cursor (nome do
// último lote lido), para a Sol fundir no Muse deduplicando por event_id.
import { json, locked, unauthorized, requireStore } from "../_lib/http.js";
import { bearerToken, verifySecret } from "../_lib/auth.js";

export const config = { runtime: "nodejs" };

export async function GET(request) {
  const { store, env, response } = requireStore();
  if (response) return response;
  if (!env.syncTokenHash) return locked();
  if (!verifySecret(bearerToken(request), env.syncTokenHash)) return unauthorized();
  const url = new URL(request.url);
  const since = url.searchParams.get("since") || null;
  const { batches, cursor } = await store.readBatches(since);
  const seen = new Set();
  const events = [];
  for (const batch of batches) {
    for (const event of batch.events) {
      if (seen.has(event.event_id)) continue;
      seen.add(event.event_id);
      events.push({ ...event, batch: batch.pathname });
    }
  }
  return json({ events, next_cursor: cursor, cursor });
}
