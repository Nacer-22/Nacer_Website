const UPSTREAM = "https://haxreseller-production.up.railway.app";

const ALLOWED = {
  GET: new Set([
    "/health",
    "/api/public/maintenance",
    "/api/public/site/visit",
    "/api/public/site/access-check"
  ]),
  POST: new Set(["/api/check", "/api/verify", "/api/push/vapid-public-key", "/api/push/subscribe", "/api/push/unsubscribe"])
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, no-cache, must-revalidate",
      "x-content-type-options": "nosniff"
    }
  });
}

function getVisitorId(request) {
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(/(?:^|;)\s*hax_site_visitor=([A-Za-z0-9_-]{16,128})(?:;|$)/);
  if (match) return { id: match[1], isNew: false };
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const id = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  return { id, isNew: true };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Never serve previously published subscription/config assets, even if an
    // old deployment or stale static asset is still present in the Pages build.
    if (url.pathname === "/config" || url.pathname.startsWith("/config/")) {
      return json({ error: "Not found" }, 404);
    }


    // Non-sensitive marker used to confirm that Pages Advanced Mode is active.
    if (url.pathname === "/__hax_worker_health") {
      return json({ ok: true, service: "HAX_NON_ROOT_PAGES_WORKER", version: "20261207-origin-safe" });
    }

    // Only the legacy PHP-proxy URL is handled here. All other requests
    // are served as normal static Cloudflare Pages assets.
    if (url.pathname !== "/api-proxy.php") {
      return env.ASSETS.fetch(request);
    }

    const method = request.method.toUpperCase();
    const path = url.searchParams.get("path") || "";
    if (!ALLOWED[method] || !ALLOWED[method].has(path)) {
      return json({ error: "Not found" }, 404);
    }

    let body;
    if (method === "POST") {
      const raw = await request.arrayBuffer();
      if (raw.byteLength > 20480) return json({ error: "Request too large" }, 413);
      body = raw;
    }

    const visitor = getVisitorId(request);
    const headers = new Headers({
      "Accept": "application/json",
      "Content-Type": "application/json",
      "X-Hax-Visitor-ID": visitor.id,
      "X-Hax-Site-Path": (request.headers.get("Referer") || url.origin + "/").slice(0, 300),
      "X-Hax-Client-UA": (request.headers.get("User-Agent") || "").slice(0, 240),
      "X-Hax-Client-Platform": (request.headers.get("Sec-CH-UA-Platform") || "").slice(0, 60),
      "X-Hax-Client-Model": (request.headers.get("Sec-CH-UA-Model") || "").slice(0, 80),
      "X-Hax-Page": (request.headers.get("Referer") || "/").slice(0, 300)
    });

    const clientIp = request.headers.get("CF-Connecting-IP");
    if (clientIp) headers.set("X-Hax-Client-IP", clientIp);
    // Public Pages traffic must use the allowlisted visitor-header gate, not the legacy secret gate.
    const requestOrigin = request.headers.get("Origin");
    if (requestOrigin) headers.set("Origin", requestOrigin);

    let upstreamResponse;
    try {
      upstreamResponse = await fetch(UPSTREAM + path, {
        method,
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(22000)
      });
    } catch (error) {
      return json({
        error: "تعذر على خادم الموقع الاتصال بخادم التحقق.",
        detail: String(error && error.message || "Upstream connection failed")
      }, 502);
    }

    const responseHeaders = new Headers({
      "Content-Type": upstreamResponse.headers.get("Content-Type") || "application/json; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Content-Type-Options": "nosniff"
    });

    if (visitor.isNew) {
      responseHeaders.append(
        "Set-Cookie",
        "hax_site_visitor=" + visitor.id + "; Max-Age=7776000; Path=/; Secure; HttpOnly; SameSite=Lax"
      );
    }

    return new Response(upstreamResponse.body, {
      status: upstreamResponse.status,
      headers: responseHeaders
    });
  }
};
