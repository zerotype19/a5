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
  const scope = getCloudflareRequestScope();
  const scopeAllowed = isAdminRequestScope(scope, env.A5_STAGING === "true");
  const issuer = configuredAccessIssuer(env.CF_ACCESS_TEAM_DOMAIN);
  const audience = env.CF_ACCESS_AUD?.trim();
  const diagnostic = (stage: string, detail: Record<string, boolean | string>) => {
    if (env.A5_WRITE_FREEZE === "true") console.info("a5-auth-diagnostic", {
      stage, scope_present: Boolean(scope), scope_allowed: scopeAllowed,
      db_present: Boolean(env.DB), config_present: Boolean(issuer && audience), ...detail,
    });
  };
  diagnostic("resolve", {});
  if (!scopeAllowed) { diagnostic("result", { reason: "forbidden_scope" }); return { ok: false, reason: "forbidden" }; }
  if (!issuer || !audience || !env.DB) { diagnostic("result", { reason: "configuration" }); return { ok: false, reason: "configuration" }; }
  const token = (await headers()).get("cf-access-jwt-assertion");
  diagnostic("header", { jwt_header_present: Boolean(token) });
  const identity = await validateAccessJwt(token, { issuer, audience }, { onFailure: category => diagnostic("jwt", { failure_category: category }) });
  if (!identity) { diagnostic("result", { reason: "jwt_invalid" }); return { ok: false, reason: "unauthenticated" }; }
  const result = await authorizeVerifiedIdentity(identity, getDatabase());
  diagnostic("result", { reason: result.ok ? "authorized" : `mapping_${result.reason}` });
  return result;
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
