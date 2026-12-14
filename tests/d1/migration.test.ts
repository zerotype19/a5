import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("D1 schema, deterministic snapshot restore, and operational guards", () => {
  const result = spawnSync("python3", ["scripts/migration/test_snapshot.py"], {
    cwd: process.cwd(),
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
