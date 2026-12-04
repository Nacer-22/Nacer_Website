# HAX_NON_ROOT — Cloudflare complete connection fix

This branch fixes the site's broken PHP API relay on Cloudflare and keeps the current HAX client UI.

## Root cause

The client calls `/api-proxy.php?path=...`. Cloudflare Workers/Pages static hosting does not execute PHP files. The browser therefore never receives a valid API response from the Railway backend.

## What this branch changes

- Replaces the PHP relay at runtime with a Cloudflare Worker handler for the same `/api-proxy.php?path=...` URL. The original PHP file remains only as a source/reference file and is excluded from deployed assets.
- Proxies approved client endpoints: `/api/public/site/visit`, `/api/public/site/access-check`, `/api/public/maintenance`, `/api/check`, and `/api/verify`.
- Proxies the authenticated client-dashboard paths under `/api/auth/*`, `/api/admin/*`, and `/api/reseller/*` through the same origin, avoiding browser CORS/CSP issues.
- Creates/reuses a first-party `hax_site_visitor` cookie and forwards Cloudflare's `CF-Connecting-IP`, visitor ID, user-agent, platform, model, and page information to Railway.
- Uses the Railway backend's existing public visitor-header bridge; no manually entered Cloudflare Secret or Variable is required.
- Does not expose `/api/private/*` security-management endpoints through the public Worker. Existing backend authentication for admin/reseller actions remains required.
- Leaves the site's HTML/CSS visual design intact.

## Deploy to the existing Worker (recommended; preserves workers.dev URL)

The Wrangler config uses `name: "hax"`. This must match the existing Worker name shown in Cloudflare.

1. Open Cloudflare Dashboard → **Workers & Pages** → choose the existing Worker **hax**.
2. Open **Settings → Builds** → **Connect**.
3. Connect GitHub and select repository `Nacer-22/Nacer_Website`.
4. Set the production branch to `hax-cloudflare-complete-fix`.
5. Leave the root directory blank/default so Cloudflare uses the repository root.
6. Leave the build command empty. Use deploy command `npx wrangler deploy`.
7. Save and deploy. No Secret or Variable is needed for this version.

Cloudflare Workers Builds can connect an existing Worker to GitHub from Settings → Builds, and automatically deploy commits from the selected branch. The Worker name must match the `name` in Wrangler config.

## Diagnostic after deployment

Open:

`https://hax.haxnonroot.workers.dev/__hax/diagnostics`

Expected healthy result:

- `ok: true`
- `upstreamStatus: 200`
- `upstreamService: "HAX_RESELLER"`
- `clientProxy: "ready"`
- `visitorTrackingHeaders: "enabled"`
- `secretRequired: false`

If it returns 502, the response identifies whether Cloudflare Worker could not reach the Railway origin or whether the origin did not return the expected health payload.

## Alternative: new Pages project

A Pages project can also use this branch through **Git integration** (not Dashboard drag-and-drop Direct Upload for Functions). Connect the repository, select branch `hax-cloudflare-complete-fix`, leave the build command empty, and use `.` as the output directory. This produces a Pages hostname; it will not automatically keep the existing `workers.dev` hostname.

## Security limitations

This no-manual-secret version trusts the Cloudflare edge-injected client IP and a first-party random visitor ID. The visitor ID is pseudonymous and is not a device fingerprint. Public visitor metadata can be spoofed by a client that bypasses Cloudflare and calls Railway directly; for stronger origin protection, use a server-side shared secret kept only in Cloudflare and Railway. Never place a shared secret in client-side files.
