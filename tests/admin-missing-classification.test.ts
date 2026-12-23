import assert from "node:assert/strict";
import { test } from "node:test";
import { missingClassification } from "../src/lib/admin/missing-classification.ts";

test("the lead screen asks only for the classification fields that still need saving", () => {
  assert.equal(missingClassification(null, null), "service and town");
  assert.equal(missingClassification("electrical", null), "town");
  assert.equal(missingClassification(null, "madison"), "service");
  assert.equal(missingClassification("electrical", "madison"), null);
});
