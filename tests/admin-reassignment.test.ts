import assert from "node:assert/strict";
import { test } from "node:test";
import { withCloudflareEnv } from "../src/lib/cloudflare/context.ts";
import { canReassignLead, isReassignmentEnabled } from "../src/lib/admin/reassignment.ts";

const sent = {status: "ASSIGNED", acceptedAt: null, passedAt: null, notificationStatus: "SENT"} as const;

test("the release button uses its own flag and is available before and after the reminder", () => {
  withCloudflareEnv({ENABLE_LEAD_REASSIGNMENT: "false", ENABLE_NETWORK_FOLLOWUP: "true"}, () => {
    assert.equal(isReassignmentEnabled(), false);
    assert.equal(canReassignLead("ASSIGNED", sent), false);
  });
  withCloudflareEnv({ENABLE_LEAD_REASSIGNMENT: "true", ENABLE_NETWORK_FOLLOWUP: "false"}, () => {
    assert.equal(canReassignLead("ASSIGNED", sent), true);
    assert.equal(canReassignLead("ASSIGNED", {...sent, notificationStatus: "FAILED"}), true);
    assert.equal(canReassignLead("ASSIGNED", {...sent, notificationStatus: null}), true);
  });
});

test("the release button stays hidden for answered, closed, missing and sending assignments", () => {
  withCloudflareEnv({ENABLE_LEAD_REASSIGNMENT: "true"}, () => {
    for (const status of ["ACCEPTED", "PASSED", "CANCELLED"] as const) {
      assert.equal(canReassignLead("ASSIGNED", {...sent, status}), false);
    }
    assert.equal(canReassignLead("ACCEPTED", sent), false);
    assert.equal(canReassignLead("ASSIGNED", undefined), false);
    assert.equal(canReassignLead("ASSIGNED", {...sent, acceptedAt: "2026-01-01"}), false);
    assert.equal(canReassignLead("ASSIGNED", {...sent, passedAt: "2026-01-01"}), false);
    assert.equal(canReassignLead("ASSIGNED", {...sent, notificationStatus: "PENDING"}), false);
  });
});
