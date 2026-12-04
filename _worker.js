const UPSTREAM = "https://haxreseller-production.up.railway.app";
const VISITOR_COOKIE = "hax_site_visitor";
const VISITOR_MAX_AGE = 90 * 24 * 60 * 60;
const PUBLIC_CLIENT_GET = new Set([
  "/health",
  "/api/public/maintenance",
  "/api/public/site/visit",
  "/api/public/site/access-check"
]);
const PUBLIC_CLIENT_POST = new Set(["/api/check", "/api/verify"]);
const DASHBOARD_METHODS = new Set(["GET", "POST", "PATCH", "DELETE"]);

function json(data, status = 200, extraHeaders = {}) {
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(JSON.stringify(data), { status, headers });
}

function getCookie(request, name) {
  const cookieHeader = request.headers.get("Cookie") || "";
  const prefix = name + "=";
  for (const part of cookieHeader.split(";")) {
    const item = part.trim();
    if (item.startsWith(prefix)) return item.slice(prefix.length);
  }
  return "";
}

function isValidVisitorId(value) {
  return /^[A-Za-z0-9_-]{16,128}$/.test(value);
}

function createVisitorId() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}

function resolveVisitor(request) {
  const existing = getCookie(request, VISITOR_COOKIE);
  if (isValidVisitorId(existing)) return { id: existing, created: false };
  return { id: createVisitorId(), created: true };
}

function makeUpstreamHeaders(request, visitorId, clientIp, requestUrl) {
  const headers = new Headers();
  for (const name of [
    "accept", "content-type", "authorization", "user-agent",
    "sec-ch-ua-platform", "sec-ch-ua-model"
  ]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value.slice(0, 1000));
  }

  // Never forward browser Origin or client-supplied proxy identity headers.
  // Cloudflare supplies the trusted source IP through CF-Connecting-IP.
  headers.set("X-Hax-Client-IP", clientIp);
  headers.set("X-Hax-Visitor-ID", visitorId);
  headers.set("X-Hax-Site-Path", (requestUrl.pathname + requestUrl.search).slice(0, 300));
  headers.set("X-Hax-Page", (request.headers.get("Referer") || "/").slice(0, 300));
  headers.set("X-Hax-Client-UA", (request.headers.get("User-Agent") || "").slice(0, 240));

  const platform = request.headers.get("Sec-CH-UA-Platform");
  const model = request.headers.get("Sec-CH-UA-Model");
  if (platform) headers.set("X-Hax-Client-Platform", platform.slice(0, 60));
  if (model) headers.set("X-Hax-Client-Model", model.slice(0, 80));
  return headers;
}

function isAllowedProxyRequest(path, method) {
  if (method === "GET" && PUBLIC_CLIENT_GET.has(path)) return true;
  if (method === "POST" && PUBLIC_CLIENT_POST.has(path)) return true;
  return false;
}

function isAllowedDirectApi(path, method) {
  if (!DASHBOARD_METHODS.has(method)) return false;
  if (/^\/api\/(?:auth|admin|reseller)\/[A-Za-z0-9_./-]+$/.test(path)) return true;
  if (method === "GET" && [
    "/api/public/maintenance",
    "/api/public/site/visit",
    "/api/public/site/access-check"
  ].includes(path)) return true;
  if (method === "POST" && ["/api/check", "/api/verify"].includes(path)) return true;
  return false;
}

function withVisitorCookie(response, visitor) {
  if (!visitor.created) return response;
  const headers = new Headers(response.headers);
  headers.append(
    "Set-Cookie",
    VISITOR_COOKIE + "=" + visitor.id +
      "; Max-Age=" + VISITOR_MAX_AGE +
      "; Path=/; Secure; HttpOnly; SameSite=Lax"
  );
  headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

async function proxyToRailway(request, targetPath, targetSearch = "") {
  const visitor = resolveVisitor(request);
  const clientIp = String(request.headers.get("CF-Connecting-IP") || "").trim();
  if (!clientIp) {
    return json({
      error: "تعذر تحديد عنوان الزائر من Cloudflare. تأكد من نشر Worker على نطاق Cloudflare."
    }, 502);
  }

  const requestUrl = new URL(request.url);
  const headers = makeUpstreamHeaders(request, visitor.id, clientIp, requestUrl);
  const method = request.method.toUpperCase();
  const init = { method, headers, redirect: "manual" };
  if (method !== "GET" && method !== "HEAD") init.body = request.body;

  try {
    const upstreamResponse = await fetch(UPSTREAM + targetPath + targetSearch, init);
    const responseHeaders = new Headers(upstreamResponse.headers);
    responseHeaders.set("Cache-Control", "no-store, no-cache, must-revalidate");
    responseHeaders.set("X-Content-Type-Options", "nosniff");
    const response = new Response(upstreamResponse.body, {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: responseHeaders
    });
    return withVisitorCookie(response, visitor);
  } catch (_error) {
    return withVisitorCookie(json({
      error: "تعذر على وسيط Cloudflare الاتصال بخادم HAX_RESELLER. تحقق من حالة Railway ثم أعد المحاولة.",
      code: "UPSTREAM_CONNECTION_FAILED"
    }, 502), visitor);
  }
}

async function diagnostics() {
  try {
    const response = await fetch(UPSTREAM + "/health", {
      method: "GET",
      headers: { Accept: "application/json" },
      redirect: "manual"
    });
    const data = await response.json().catch(() => ({}));
    const ok = response.ok && data.ok === true && data.service === "HAX_RESELLER";
    return json({
      ok,
      worker: "HAX_NON_ROOT_CLOUDFLARE_PROXY",
      upstreamStatus: response.status,
      upstreamService: data.service || null,
      clientProxy: "ready",
      visitorTrackingHeaders: "enabled",
      secretRequired: false
    }, ok ? 200 : 502);
  } catch (_error) {
    return json({
      ok: false,
      worker: "HAX_NON_ROOT_CLOUDFLARE_PROXY",
      upstreamStatus: 0,
      error: "تعذر الوصول إلى خادم Railway من Worker."
    }, 502);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();

    if (url.pathname === "/__hax/diagnostics" && method === "GET") {
      return diagnostics();
    }

    if (url.pathname === "/api-proxy.php") {
      const targetPath = url.searchParams.get("path") || "";
      if (!isAllowedProxyRequest(targetPath, method)) {
        return json({ error: "Not found" }, 404);
      }
      return proxyToRailway(request, targetPath);
    }

    if (url.pathname.startsWith("/api/")) {
      if (!isAllowedDirectApi(url.pathname, method)) {
        return json({ error: "Not found" }, 404);
      }
      return proxyToRailway(request, url.pathname, url.search);
    }

    if (url.pathname === "/health" && method === "GET") {
      return proxyToRailway(request, "/health");
    }

    if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
      return env.ASSETS.fetch(request);
    }

    return json({
      ok: false,
      error: "Static assets binding ASSETS is missing. Configure Workers Static Assets before deploying this Worker."
    }, 503);
  }
};