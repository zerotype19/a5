import assert from "node:assert/strict";
import { test } from "node:test";
import { MUNICIPALITIES } from "../config/locations.ts";
import { ZIP_TOWNS } from "../src/lib/admin/zip-towns.ts";
import { leadTownOptions } from "../src/lib/admin/lead-town.ts";
import { loadEligibleVendors } from "../src/lib/admin/vendors.ts";

test("prefill the postal town for 07950 and offer the other municipalities", () => {
  const options = leadTownOptions("07950", null);
  assert.equal(options.selectedId, "morris-plains");
  assert.equal(options.shared, true);
  assert.deepEqual(options.towns.map(town => town.id), [
    "morris-plains", "parsippany-troy-hills", "morris-township", "hanover-township", "denville",
  ]);
  assert.equal(leadTownOptions(" 07950-1234 ", null).selectedId, "morris-plains");
  assert.equal(leadTownOptions("07932", null).selectedId, "florham-park");
  assert.equal(leadTownOptions("07030", null).selectedId, "hoboken");
});

test("saved locations win, even for a different ZIP, a historical area or a shared ZIP", () => {
  assert.equal(leadTownOptions("07950", "parsippany-troy-hills").selectedId, "parsippany-troy-hills");
  assert.equal(leadTownOptions("07950", "hoboken").selectedId, "hoboken");
  assert.equal(leadTownOptions("07928", "chatham").selectedId, "chatham");
  assert.equal(leadTownOptions(null, "madison").selectedId, "madison");
});

test("ambiguous ZIPs narrow the list without guessing, unknown ZIPs keep manual selection", () => {
  const options = leadTownOptions("07928", null);
  assert.equal(options.selectedId, "");
  assert.equal(options.shared, true);
  assert.deepEqual(options.towns.slice(0, 2).map(town => town.id), ["chatham-township", "chatham-borough"]);
  for (const zip of [null, "", "7950", "07950-12", "07950x", "10001", "07920", "constructor"]) {
    assert.deepEqual(leadTownOptions(zip, null), { towns: [], selectedId: "", shared: false });
  }
});

test("all and only registered municipalities appear, with no duplicate options or orphan defaults", () => {
  const seen = new Set<string>();
  for (const zip of Object.keys(ZIP_TOWNS)) {
    assert.match(zip, /^0\d{4}$/);
    const { selectedId, towns, shared } = leadTownOptions(zip, null);
    const ids = towns.map(town => town.id);
    assert.ok(ids.length);
    assert.equal(ids.length, ZIP_TOWNS[zip]?.ids.length);
    assert.equal(ids.length, new Set(ids).size);
    if (selectedId) assert.equal(ids[0], selectedId);
    if (!shared) assert.equal(ids.length, 1);
    ids.forEach(id => seen.add(id));
  }
  assert.deepEqual(seen, new Set(MUNICIPALITIES.map(town => town.id)));
});

test("a suggestion alone cannot load a vendor list before classification", async () => {
  assert.deepEqual(await loadEligibleVendors({ serviceId: "handyman", locationId: null }), []);
  assert.deepEqual(await loadEligibleVendors({ serviceId: null, locationId: "madison" }), []);
});
