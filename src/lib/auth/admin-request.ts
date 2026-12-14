import type { CloudflareRequestScope } from "../cloudflare/context.ts";

/** Access protects the admin path; even a valid JWT grants no authority on a public path. */
export function isAdminRequestScope(scope: CloudflareRequestScope | null, staging: boolean): boolean {
  return !!scope && /^\/admin(?:\/|$)/.test(scope.pathname)
    && (staging || scope.hostname === "www.a5homeservices.com");
}
