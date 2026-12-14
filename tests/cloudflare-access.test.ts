import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { webcrypto } from "node:crypto";
import { configuredAccessIssuer, matchAdminIdentity, validateAccessJwt } from "../src/lib/auth/access-jwt.ts";

const issuer = "https://a5-test.cloudflareaccess.com";
const audience = "a5-admin-audience";
const keyPair = await webcrypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = { ...await webcrypto.subtle.exportKey("jwk", keyPair.publicKey), kid: "test-key", alg: "RS256", use: "sig" };
const base = { iss: issuer, aud: [audience], exp: 2_000_000_100, nbf: 1_999_999_900, sub: "verified-subject", email: "Operator@Example.com" };
async function signed(claims: Record<string, unknown> = base, header = { alg: "RS256", kid: "test-key" }): Promise<string> {
  const body = [header, claims].map(value => Buffer.from(JSON.stringify(value)).toString("base64url")).join(".");
  const signature = await webcrypto.subtle.sign("RSASSA-PKCS1-v1_5", keyPair.privateKey, Buffer.from(body));
  return `${body}.${Buffer.from(signature).toString("base64url")}`;
}
const options = { now: 2_000_000_000, loadKeys: async () => ({ keys: [jwk] }) };

describe("Cloudflare Access identity boundary", () => {
  it("accepts a correctly signed intended-application JWT and normalizes only the verified email", async () => {
    assert.deepEqual(await validateAccessJwt(await signed(), { issuer, audience }, options), { issuer, subject: "verified-subject", email: "operator@example.com" });
  });
  it("rejects forged signature, unsigned algorithm, wrong app, wrong issuer, expiry and future nbf", async () => {
    const valid = await signed();
    const signature = valid.split(".")[2]!;
    const forged = valid.slice(0, valid.lastIndexOf(".") + 1) + (signature[0] === "A" ? "B" : "A") + signature.slice(1);
    for (const token of [forged, await signed(base, { alg: "none", kid: "test-key" }), await signed({ ...base, aud: ["another-app"] }), await signed({ ...base, iss: "https://attacker.cloudflareaccess.com" }), await signed({ ...base, exp: options.now }), await signed({ ...base, nbf: options.now + 1 }), await signed({ ...base, email: undefined })]) {
      assert.equal(await validateAccessJwt(token, { issuer, audience }, options), null);
    }
  });
  it("fails closed on unavailable or ambiguous signing keys", async () => {
    assert.equal(await validateAccessJwt(await signed(), { issuer, audience }, { ...options, loadKeys: async () => { throw new Error("offline"); } }), null);
    assert.equal(await validateAccessJwt(await signed(), { issuer, audience }, { ...options, loadKeys: async () => ({ keys: [jwk, jwk] }) }), null);
  });
  it("reports only fixed failure categories without changing verification decisions", async () => {
    const failures: string[] = [];
    const check = async (token: string, expected: string, overrides = {}) => {
      failures.length = 0;
      assert.equal(await validateAccessJwt(token, { issuer, audience }, { ...options, ...overrides, onFailure: category => failures.push(category) }), null);
      assert.deepEqual(failures, [expected]);
    };
    await check("not-a-token", "format");
    await check(await signed(base, { alg: "none", kid: "test-key" }), "header");
    await check(await signed({ ...base, iss: "https://other.cloudflareaccess.com" }), "iss");
    await check(await signed({ ...base, aud: ["other-app"] }), "aud");
    await check(await signed({ ...base, exp: options.now }), "exp");
    await check(await signed({ ...base, nbf: options.now + 1 }), "nbf");
    await check(await signed({ ...base, iat: options.now + 61 }), "iat");
    await check(await signed({ ...base, email: undefined }), "identity");
    await check(await signed(), "keyfetch", { loadKeys: async () => { throw new Error("private detail must never escape"); } });
    await check(await signed(), "keycount", { loadKeys: async () => ({ keys: [jwk, jwk] }) });
    await check(await signed(), "import", { loadKeys: async () => ({ keys: [{ ...jwk, n: undefined }] }) });
    const original = await signed();
    const signature = original.split(".")[2]!;
    await check(original.slice(0, original.lastIndexOf(".") + 1) + (signature[0] === "A" ? "B" : "A") + signature.slice(1), "verify");
    failures.length = 0;
    assert.ok(await validateAccessJwt(original, { issuer, audience }, { ...options, onFailure: category => failures.push(category) }));
    assert.deepEqual(failures, []);
  });
  it("uses only configured Cloudflare issuer endpoints", () => {
    assert.equal(configuredAccessIssuer("a5-test.cloudflareaccess.com"), issuer);
    for (const value of ["http://a5-test.cloudflareaccess.com", "https://a5-test.cloudflareaccess.com.attacker.com", "https://user:pass@a5-test.cloudflareaccess.com", "https://a5-test.cloudflareaccess.com/other"]) assert.equal(configuredAccessIssuer(value), null);
  });
  it("preserves existing actor IDs and denies absent, ambiguous or mismatched subject mappings", () => {
    const identity = { issuer, subject: "verified-subject", email: "operator@example.com" };
    const row = { user_id: "11111111-1111-4111-8111-111111111111", email: "Operator@example.com", email_normalized: "operator@example.com", access_subject: null };
    assert.equal(matchAdminIdentity(identity, [row])?.user_id, row.user_id);
    assert.equal(matchAdminIdentity(identity, []), null);
    assert.equal(matchAdminIdentity(identity, [row, { ...row, user_id: "different-actor" }]), null);
    assert.equal(matchAdminIdentity(identity, [{ ...row, email_normalized: "other@example.com" }]), null);
    assert.equal(matchAdminIdentity(identity, [{ ...row, access_subject: "someone-else" }]), null);
  });
});
