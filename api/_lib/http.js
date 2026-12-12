import { MAX_PAYLOAD_BYTES } from "../../ratings-core.js";
import { getEnv, getStore } from "./store.js";

export function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export const locked = () => json({ error: "locked" }, 503);
export const unauthorized = () => json({ error: "unauthorized" }, 401);

// Retorna {store, env} ou Response 503 locked (sem Blob configurado).
export function requireStore() {
  const env = getEnv();
  const store = getStore();
  if (!store) return { response: locked() };
  return { store, env };
}

export async function readJsonBody(request) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_PAYLOAD_BYTES) {
    return { response: json({ error: "payload_too_large" }, 413) };
  }
  const text = await request.text();
  if (text.length > MAX_PAYLOAD_BYTES) {
    return { response: json({ error: "payload_too_large" }, 413) };
  }
  try {
    return { body: text ? JSON.parse(text) : {} };
  } catch {
    return { response: json({ error: "invalid_json" }, 400) };
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function batchIdFrom(body) {
  const id = body?.batch_id;
  return typeof id === "string" && UUID_RE.test(id) ? id.toLowerCase() : null;
}
