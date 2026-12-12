import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const sha256Hex = (value) => createHash("sha256").update(String(value)).digest("hex");

function safeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

// O código pessoal e o token de sync nunca ficam em claro: só o SHA-256
// deles vai para as env vars (RATINGS_CODE_HASH / RATINGS_SYNC_TOKEN_HASH).
export function verifySecret(provided, expectedHash) {
  if (!provided || !expectedHash) return false;
  return safeEqualHex(sha256Hex(provided), String(expectedHash).trim().toLowerCase());
}

const SESSION_MAX_AGE = 180 * 24 * 60 * 60; // 180 dias, um código por aparelho

export function makeSessionCookie(secret, now = Date.now()) {
  const exp = Math.floor(now / 1000) + SESSION_MAX_AGE;
  const sig = createHmac("sha256", secret).update(String(exp)).digest("hex");
  const value = `${exp}.${sig}`;
  return {
    value,
    header: `ratings_session=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}`,
  };
}

export function clearSessionCookie() {
  return "ratings_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
}

export function verifySession(cookieHeader, secret, now = Date.now()) {
  if (!secret || !cookieHeader) return false;
  const match = /(?:^|;\s*)ratings_session=([^;]+)/.exec(cookieHeader);
  if (!match) return false;
  const [exp, sig] = match[1].split(".");
  if (!exp || !sig || Number(exp) * 1000 < now) return false;
  const expected = createHmac("sha256", secret).update(exp).digest("hex");
  return safeEqualHex(sig, expected);
}

export function bearerToken(request) {
  const header = request.headers.get("authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : null;
}

export function clientIp(request) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") || "unknown";
}

// Rate-limit de auth em memória da instância (sem gastar escrita no Blob
// a cada tentativa): no máximo 5 falhas por IP em 15 minutos por instância.
// Com código pessoal longo e comparação constant-time, é aceitável; um
// atacante distribuído entre instâncias frias não é barrado por completo.
export const AUTH_MAX_FAILURES = 5;
export const AUTH_WINDOW_MS = 15 * 60 * 1000;
const authFailures = new Map(); // ipHash -> timestamps de falha
export function authRateLimited(ipHash, now = Date.now()) {
  const recent = (authFailures.get(ipHash) || []).filter((t) => now - t < AUTH_WINDOW_MS);
  authFailures.set(ipHash, recent);
  return recent.length >= AUTH_MAX_FAILURES;
}
export function recordAuthFailure(ipHash, now = Date.now()) {
  const recent = (authFailures.get(ipHash) || []).filter((t) => now - t < AUTH_WINDOW_MS);
  recent.push(now);
  authFailures.set(ipHash, recent);
  if (authFailures.size > 1000) authFailures.clear();
}
export function clearAuthFailures(ipHash) {
  authFailures.delete(ipHash);
}
