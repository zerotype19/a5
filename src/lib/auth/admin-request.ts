import type { CloudflareRequestScope } from "../cloudflare/context.ts";

const adminPath = /^\/admin(?:\/|$)/;
const adminHost = "www.a5homeservices.com";

/** Send bare-domain bookmarks through Access. Never replay a write on another host. */
export function adminHostResponse(url: URL, method: string, staging: boolean): Response | null {
  if (staging || !adminPath.test(url.pathname) || url.hostname === adminHost) return null;
  const headers = {
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
  };
  if (url.hostname === "a5homeservices.com" && (method === "GET" || method === "HEAD")) {
    return new Response(null, {
      status: 302,
      headers: { ...headers, Location: `https://${adminHost}${url.pathname}${url.search}` },
    });
  }
  return new Response("Not found", { status: 404, headers });
}

/** Access protects the admin path; even a valid JWT grants no authority on a public path. */
export function isAdminRequestScope(scope: CloudflareRequestScope | null, staging: boolean): boolean {
  return !!scope && adminPath.test(scope.pathname)
    && (staging || scope.hostname === adminHost);
}
