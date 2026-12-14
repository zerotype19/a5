import { webcrypto } from "node:crypto";

export type AccessIdentity = { subject: string; email: string; issuer: string };
export type AccessConfiguration = { issuer: string; audience: string };
export type AccessJwtFailure = "config" | "format" | "header" | "iss" | "aud" | "exp" | "nbf" | "iat" | "identity" | "keyfetch" | "keycount" | "import" | "verify";
type AccessJwk = JsonWebKey & { kid?: string; alg?: string; use?: string };
type KeySet = { keys: AccessJwk[] };
const keyCache = new Map<string, { fetchedAt: number; keys: AccessJwk[] }>();

/** The issuer is configuration, never a URL supplied by a token. */
export function configuredAccessIssuer(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.startsWith("https://") ? value : `https://${value}`);
    if (url.protocol !== "https:" || !/^[a-z0-9-]+\.cloudflareaccess\.com$/i.test(url.hostname) || url.port || url.username || url.password || (url.pathname !== "/" && url.pathname !== "") || url.search || url.hash) return null;
    return url.origin;
  } catch { return null; }
}

async function accessKeys(issuer: string, refresh = false): Promise<KeySet> {
  const previous = keyCache.get(issuer);
  const age = previous ? Date.now() - previous.fetchedAt : Infinity;
  if (previous && (age < 60_000 || (!refresh && age < 300_000))) return { keys: previous.keys };
  // Workers before 2026-12-22 rejects redirect: "error" before issuing a request.
  // Manual + the non-2xx check below rejects redirects without following them.
  const response = await fetch(`${issuer}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(5000), redirect: "manual", cache: "no-store" });
  if (!response.ok) throw new Error("access_keys_unavailable");
  const value = await response.json() as KeySet;
  if (!Array.isArray(value.keys) || value.keys.length > 20) throw new Error("access_keys_invalid");
  keyCache.set(issuer, { fetchedAt: Date.now(), keys: value.keys });
  return value;
}

function decodePart(part: string): Record<string, unknown> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(part)) return null;
  try {
    const value: unknown = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; }
}

/** Verify Access signature and claims before considering any identity/allowlist data. */
export async function validateAccessJwt(
  token: string | null,
  config: AccessConfiguration,
  options: { now?: number; loadKeys?: (issuer: string, refresh?: boolean) => Promise<KeySet>; onFailure?: (category: AccessJwtFailure) => void } = {},
): Promise<AccessIdentity | null> {
  const reject = (category: AccessJwtFailure): null => { options.onFailure?.(category); return null; };
  if (configuredAccessIssuer(config.issuer) !== config.issuer || !config.audience.trim()) return reject("config");
  if (!token || token.length > 16_384) return reject("format");
  const parts = token.split(".");
  if (parts.length !== 3 || !/^[A-Za-z0-9_-]+$/.test(parts[2] ?? "")) return reject("format");
  const [headerPart, claimsPart, signaturePart] = parts as [string, string, string];
  const header = decodePart(headerPart), claims = decodePart(claimsPart);
  if (!header || !claims || header.alg !== "RS256" || typeof header.kid !== "string" || header.kid.length > 200 || header.crit !== undefined) return reject("header");
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const audiences = typeof claims.aud === "string" ? [claims.aud] : claims.aud;
  if (claims.iss !== config.issuer) return reject("iss");
  if (!Array.isArray(audiences) || !audiences.includes(config.audience)) return reject("aud");
  if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp) || claims.exp <= now) return reject("exp");
  if (claims.nbf !== undefined && (typeof claims.nbf !== "number" || !Number.isFinite(claims.nbf) || claims.nbf > now)) return reject("nbf");
  if (claims.iat !== undefined && (typeof claims.iat !== "number" || !Number.isFinite(claims.iat) || claims.iat > now + 60)) return reject("iat");
  if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 256 || typeof claims.email !== "string") return reject("identity");
  const email = claims.email.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reject("identity");
  let stage: AccessJwtFailure = "keyfetch";
  try {
    const loadKeys = options.loadKeys ?? accessKeys;
    let keys = (await loadKeys(config.issuer)).keys;
    if (!keys.some(key => key.kid === header.kid)) keys = (await loadKeys(config.issuer, true)).keys;
    const candidates = keys.filter(key => key.kid === header.kid && key.kty === "RSA" && (key.alg === undefined || key.alg === "RS256") && (key.use === undefined || key.use === "sig"));
    if (candidates.length !== 1) return reject("keycount");
    stage = "import";
    const key = await webcrypto.subtle.importKey("jwk", candidates[0]!, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    stage = "verify";
    const valid = await webcrypto.subtle.verify("RSASSA-PKCS1-v1_5", key, Buffer.from(signaturePart, "base64url"), Buffer.from(`${headerPart}.${claimsPart}`));
    return valid ? { subject: claims.sub, email, issuer: config.issuer } : reject("verify");
  } catch { return reject(stage); }
}

export type AdminIdentityRow = { user_id: string; email: string | null; email_normalized: string | null; access_subject?: string | null };
/** Existing actor IDs only. No account creation or automatic subject binding. */
export function matchAdminIdentity(identity: AccessIdentity, rows: readonly AdminIdentityRow[]): AdminIdentityRow | null {
  const matching = rows.filter(row => row.email_normalized === identity.email && (!row.access_subject || row.access_subject === identity.subject));
  return rows.length === 1 && matching.length === 1 ? matching[0]! : null;
}
