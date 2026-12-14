import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canonicalRedirectTarget } from "../src/lib/host/canonical-redirect.ts";

describe("canonical host redirect", () => {
  it("sends the apex to https www and keeps the path and query", () => {
    assert.equal(
      canonicalRedirectTarget({
        host: "a5homeservices.com",
        protocol: "https",
        pathname: "/privacy",
        search: "?fresh=1",
      }),
      "https://www.a5homeservices.com/privacy?fresh=1",
    );
  });

  it("sends http www to https www", () => {
    assert.equal(
      canonicalRedirectTarget({
        host: "www.a5homeservices.com",
        protocol: "http",
        pathname: "/",
        search: "",
      }),
      "https://www.a5homeservices.com/",
    );
  });

  it("repairs the exact observed plumbing URL in one hop and keeps attribution", () => {
    for (const host of ["a5homeservices.com", "www.a5homeservices.com"]) {
      assert.equal(canonicalRedirectTarget({
        host, protocol: "https", pathname: "/services/plumbing-Plumbing",
        search: "?utm_source=search",
      }), "https://www.a5homeservices.com/services/plumbing?utm_source=search");
    }
  });

  it("does not rewrite unrelated, canonical or similarly named service paths", () => {
    for (const pathname of [
      "/services/plumbing", "/services/plumbing-plumbing",
      "/services/plumbing-Plumbing/unknown", "/services/electrical-Electrical",
    ]) {
      assert.equal(canonicalRedirectTarget({
        host: "www.a5homeservices.com", protocol: "https", pathname, search: "",
      }), null);
    }
    assert.equal(canonicalRedirectTarget({
      host: "preview.workers.dev", protocol: "https",
      pathname: "/services/plumbing-Plumbing", search: "",
    }), null);
  });

  it("leaves the canonical https host and other hosts alone", () => {
    assert.equal(
      canonicalRedirectTarget({
        host: "www.a5homeservices.com",
        protocol: "https",
        pathname: "/request-service",
        search: "",
      }),
      null,
    );
    assert.equal(
      canonicalRedirectTarget({
        host: "a5-home-services.kevin-mcgovern.workers.dev",
        protocol: "https",
        pathname: "/",
        search: "",
      }),
      null,
    );
  });
});
