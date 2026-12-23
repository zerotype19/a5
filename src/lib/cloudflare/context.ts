import { AsyncLocalStorage } from 'node:async_hooks';
import type { D1Database, R2Bucket } from '../db/types.ts';
export type CloudflareEnvironment = {
  DB?: D1Database;
  LEAD_UPLOADS?: R2Bucket;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  PHOTO_GRANT_SECRET?: string;
  PHOTO_GRANT_LEGACY_SECRET?: string;
  PHOTO_GRANT_LEGACY_EXPIRES_AT?: string;
  ENABLE_OPERATIONS_ALERTS?: string;
  ENABLE_LEAD_REASSIGNMENT?: string;
  OPERATIONS_ALERT_EMAIL?: string;
  RESEND_API_KEY?: string;
  A5_WRITE_FREEZE?: string;
  A5_STAGING?: string;
  [key: string]: unknown;
};
const bindings = new AsyncLocalStorage<CloudflareEnvironment>();
export type CloudflareRequestScope = Readonly<{ hostname: string; pathname: string }>;
const requestScope = new AsyncLocalStorage<CloudflareRequestScope | null>();
/** Non-HTTP work has bindings but must never inherit a prior request's authority. */
export function withCloudflareEnv<T>(env: CloudflareEnvironment, action: () => T): T {
  return bindings.run(env, () => requestScope.run(null, action));
}
/** Scope comes from the incoming Request URL, never caller-controlled forwarding headers. */
export function withCloudflareRequest<T>(env: CloudflareEnvironment, request: Request, action: () => T): T {
  const url = new URL(request.url);
  const scope = Object.freeze({ hostname: url.hostname, pathname: url.pathname });
  return bindings.run(env, () => requestScope.run(scope, action));
}
export function getCloudflareEnv(): CloudflareEnvironment { return bindings.getStore() ?? {}; }
export function getCloudflareRequestScope(): CloudflareRequestScope | null { return requestScope.getStore() ?? null; }
