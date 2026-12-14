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
  OPERATIONS_ALERT_EMAIL?: string;
  RESEND_API_KEY?: string;
  A5_WRITE_FREEZE?: string;
  A5_STAGING?: string;
  [key: string]: unknown;
};
const bindings = new AsyncLocalStorage<CloudflareEnvironment>();
export function withCloudflareEnv<T>(env: CloudflareEnvironment, action: () => T): T { return bindings.run(env, action); }
export function getCloudflareEnv(): CloudflareEnvironment { return bindings.getStore() ?? {}; }
