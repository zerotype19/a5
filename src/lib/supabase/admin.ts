/**
 * Historical script type boundary only. The running app uses native D1 bindings.
 * Retired scripts must not reconnect to the former Supabase project, even if an
 * old environment file is loaded. Keep this fail-closed stub for archived tools.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export function getSupabaseAdmin(): SupabaseClient {
  throw new Error("legacy_retired: Supabase operations are disabled; use the verified D1 workflow.");
}
