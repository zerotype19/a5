import assert from "node:assert/strict";
import { test } from "node:test";
import { adminHostResponse, isAdminRequestScope } from "../src/lib/auth/admin-request.ts";
import { getCloudflareEnv, getCloudflareRequestScope, withCloudflareEnv, withCloudflareRequest } from "../src/lib/cloudflare/context.ts";

test("bare admin bookmarks take operators to the protected host and preserve the requested page", () => {
  for (const path of ["/admin", "/admin/login", "/admin/queue?page=2", "/admin/leads/fixture", "/admin//other.example"]) {
    for (const method of ["GET", "HEAD"]) {
      const response = adminHostResponse(new URL("https://a5homeservices.com" + path), method, false);
      assert.equal(response?.status, 302);
      assert.equal(response.headers.get("Location"), "https://www.a5homeservices.com" + path);
      assert.match(response.headers.get("Cache-Control") ?? "", /no-store/);
      assert.equal(response.body, null);
      assert.equal(adminHostResponse(new URL("https://www.a5homeservices.com" + path), method, false), null);
    }
  }
});

test("admin redirects are limited to bare-host navigation", () => {
  for (const method of ["POST", "PUT", "DELETE", "OPTIONS", "PATCH"]) {
    const response = adminHostResponse(new URL("https://a5homeservices.com/admin/leads"), method, false);
    assert.equal(response?.status, 404);
    assert.equal(response.headers.has("Location"), false);
  }
  for (const host of ["preview.workers.dev", "a5homeservices.com.other.example"]) {
    assert.equal(adminHostResponse(new URL(`https://${host}/admin`), "GET", false)?.status, 404);
  }
  assert.equal(adminHostResponse(new URL("https://preview.workers.dev/admin"), "GET", true), null);
  assert.equal(adminHostResponse(new URL("https://www.a5homeservices.com/admin"), "POST", false), null);
  assert.equal(adminHostResponse(new URL("https://a5homeservices.com/administrator"), "GET", false), null);
});

test("admin authority is confined to the canonical admin path, including server-action POSTs", () => {
  for (const pathname of ["/admin", "/admin/login", "/admin/leads/fixture", "/admin/photos/fixture"]) assert.equal(isAdminRequestScope({ hostname: "www.a5homeservices.com", pathname }, false), true);
  for (const pathname of ["/", "/services", "/request-service", "/api/submit-project-request", "/administrator", "/adminish", "/ad%6din", "//admin"]) {
    assert.equal(isAdminRequestScope({ hostname: "www.a5homeservices.com", pathname }, false), false);
    assert.equal(isAdminRequestScope({ hostname: "preview.workers.dev", pathname }, true), false);
  }
  for (const hostname of ["a5-home-services.kevin-mcgovern.workers.dev", "a5homeservices.com", "www.a5homeservices.com.attacker.example"]) assert.equal(isAdminRequestScope({ hostname, pathname: "/admin" }, false), false);
  assert.equal(isAdminRequestScope({ hostname: "preview.workers.dev", pathname: "/admin/queue" }, true), true);
  assert.equal(isAdminRequestScope(null, false), false);
});

test("trusted URL scope ignores spoofed forwarding headers and stays isolated across concurrent requests", async () => {
  const forged = new Request("https://preview.workers.dev/services", { method: "POST", headers: { host: "www.a5homeservices.com", "x-forwarded-host": "www.a5homeservices.com", "x-forwarded-uri": "/admin", "next-action": "captured-action", "cf-access-jwt-assertion": "validity-is-irrelevant-outside-admin" } });
  await Promise.all([
    withCloudflareRequest({ A5_STAGING: "false" }, forged, async () => {
      await new Promise(resolve => setTimeout(resolve, 5));
      assert.deepEqual(getCloudflareRequestScope(), { hostname: "preview.workers.dev", pathname: "/services" });
      assert.equal(isAdminRequestScope(getCloudflareRequestScope(), false), false);
    }),
    withCloudflareRequest({ A5_STAGING: "false" }, new Request("https://www.a5homeservices.com/admin/queue"), async () => {
      await Promise.resolve();
      assert.equal(isAdminRequestScope(getCloudflareRequestScope(), false), true);
      await withCloudflareEnv({ A5_STAGING: "true" }, async () => {
        assert.equal(getCloudflareRequestScope(), null);
        assert.equal(getCloudflareEnv().A5_STAGING, "true");
      });
      assert.equal(getCloudflareEnv().A5_STAGING, "false");
      assert.equal(isAdminRequestScope(getCloudflareRequestScope(), false), true);
    }),
  ]);
  assert.equal(getCloudflareRequestScope(), null);
});
