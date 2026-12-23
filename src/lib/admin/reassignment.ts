import { getCloudflareEnv } from "../cloudflare/context.ts";
import type { AssignmentRow } from "./vendors.ts";

export function isReassignmentEnabled(): boolean {
  return (getCloudflareEnv().ENABLE_LEAD_REASSIGNMENT ?? process.env.ENABLE_LEAD_REASSIGNMENT) === "true";
}

/** Display only. The release transaction rechecks the current lead and assignment. */
export function canReassignLead(
  leadStatus: string,
  assignment: Pick<AssignmentRow, "status" | "notificationStatus" | "acceptedAt" | "passedAt"> | undefined,
): boolean {
  return leadStatus === "ASSIGNED" && assignment?.status === "ASSIGNED"
    && !assignment.acceptedAt && !assignment.passedAt
    && assignment.notificationStatus !== "PENDING" && isReassignmentEnabled();
}
