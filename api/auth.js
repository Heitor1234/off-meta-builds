// POST {code} -> cookie de sessão HttpOnly; POST {action:"logout"} limpa;
// GET -> estado da sessão. Código pessoal com hash SHA-256 hex em
// RATINGS_CODE_HASH, cookie assinado com RATINGS_SESSION_SECRET,
// comparação constant-time, rate-limit em memória (sem escrita no Blob).
import { json, locked, readJsonBody, requireStore } from "./_lib/http.js";
import {
  verifySecret, verifySession, makeSessionCookie, clearSessionCookie,
  clientIp, sha256Hex, authRateLimited, recordAuthFailure, clearAuthFailures,
} from "./_lib/auth.js";

export const config = { runtime: "nodejs" };

export async function GET(request) {
  const { env, response } = requireStore();
  if (response) return response;
  if (!env.sessionSecret) return locked();
  const authenticated = verifySession(request.headers.get("cookie"), env.sessionSecret);
  return json({ authenticated, locked: false });
}

export async function POST(request) {
  const { env, response } = requireStore();
  if (response) return response;
  if (!env.codeHash || !env.sessionSecret) return locked();
  const { body, response: bodyError } = await readJsonBody(request);
  if (bodyError) return bodyError;
  if (body.action === "logout") {
    return json({ authenticated: false }, 200, { "Set-Cookie": clearSessionCookie() });
  }
  const ipHash = sha256Hex(clientIp(request) + ":" + env.sessionSecret);
  if (authRateLimited(ipHash)) {
    return json({ error: "rate_limited" }, 429, { "Retry-After": "900" });
  }
  const ok = typeof body.code === "string" && verifySecret(body.code, env.codeHash);
  if (!ok) {
    recordAuthFailure(ipHash);
    return json({ error: "invalid_code" }, 401);
  }
  clearAuthFailures(ipHash);
  const cookie = makeSessionCookie(env.sessionSecret);
  return json({ authenticated: true }, 200, { "Set-Cookie": cookie.header });
}
