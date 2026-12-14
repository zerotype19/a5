import { cache } from "react";
import { headers } from "next/headers";
import { getDatabase } from "../db/client.ts";
import { getCloudflareEnv, getCloudflareRequestScope } from "../cloudflare/context.ts";
import { isAdminRequestScope } from "../auth/admin-request.ts";
import { configuredAccessIssuer, validateAccessJwt } from "../auth/access-jwt.ts";

import { authorizeVerifiedIdentity, type AdminAuthResult } from "../auth/admin-identity.ts";
export type { AdminAuthResult } from "../auth/admin-identity.ts";

/** Signed Access identity first, then the preserved, active application allowlist. */
export const resolveAdminAccess = cache(async function resolveAdminAccess(): Promise<AdminAuthResult> {
  const env = getCloudflareEnv();
  if (!isAdminRequestScope(getCloudflareRequestScope(), env.A5_STAGING === "true")) return { ok: false, reason: "forbidden" };
  const issuer = configuredAccessIssuer(env.CF_ACCESS_TEAM_DOMAIN);
  const audience = env.CF_ACCESS_AUD?.trim();
  if (!issuer || !audience || !env.DB) return { ok: false, reason: "configuration" };
  const identity = await validateAccessJwt((await headers()).get("cf-access-jwt-assertion"), { issuer, audience });
  if (!identity) return { ok: false, reason: "unauthenticated" };
  return authorizeVerifiedIdentity(identity, getDatabase());
});

export async function requireAdminAccess(): Promise<Extract<AdminAuthResult, { ok: true }>> {
  const result = await resolveAdminAccess();
  if (!result.ok) throw new AdminAccessError(result.reason);
  return result;
}

export class AdminAccessError extends Error {
  readonly reason: Exclude<AdminAuthResult, { ok: true }>["reason"];
  constructor(reason: Exclude<AdminAuthResult, { ok: true }>["reason"]) {
    super(`admin_access_${reason}`);
    this.name = "AdminAccessError";
    this.reason = reason;
  }
}
