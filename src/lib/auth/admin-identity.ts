import { matchAdminIdentity, type AccessIdentity, type AdminIdentityRow } from "./access-jwt.ts";
import type { createDatabase } from "../db/client.ts";
export type AdminAuthResult =
  | { ok: true; userId: string; email: string | null }
  | { ok: false; reason: "unauthenticated" | "forbidden" | "inactive" | "configuration" };

/** A verified identity can only use an existing actor whose allowlist entry is active. */
export async function authorizeVerifiedIdentity(identity: AccessIdentity, db: ReturnType<typeof createDatabase>): Promise<AdminAuthResult> {
  try {
    const identities = await db.from("admin_identities").select("user_id,email,email_normalized,access_subject").eq("email_normalized", identity.email);
    if (identities.error) return { ok: false, reason: "configuration" };
    const mapped = matchAdminIdentity(identity, (identities.data ?? []) as unknown as AdminIdentityRow[]);
    if (!mapped) return { ok: false, reason: "forbidden" };
    const allow = await db.from("admin_users").select("user_id,active").eq("user_id", mapped.user_id).maybeSingle();
    if (allow.error) return { ok: false, reason: "configuration" };
    if (!allow.data) return { ok: false, reason: "forbidden" };
    if (allow.data.active !== true && allow.data.active !== 1) return { ok: false, reason: "inactive" };
    return { ok: true, userId: mapped.user_id, email: mapped.email };
  } catch { return { ok: false, reason: "configuration" }; }
}
