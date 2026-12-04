# HAX_NON_ROOT — Cloudflare repair build

This branch fixes the Cloudflare-to-Railway connection without requiring a manually entered Secret or Variable.

## What was fixed

- The client sends its legacy `/api-proxy.php?path=...` requests to the Cloudflare Worker. Cloudflare does not execute PHP, so `_worker.js` now handles that route itself.
- The Worker forwards the approved client endpoints to the fixed HAX_RESELLER Railway origin.
- It creates and stores the same first-party `hax_site_visitor` cookie used by the former PHP relay.
- It takes the visitor IP from Cloudflare's `CF-Connecting-IP` header, and forwards the visitor ID, user agent, platform, model, and page path.
- It also proxies the authenticated `/api/auth/*`, `/api/admin/*`, and `/api/reseller/*` dashboard endpoints through the same origin.
- `assets/config.js` now uses a relative same-origin API base, avoiding CORS and Content-Security-Policy conflicts.
- Private `/api/private/*` routes are not exposed through this public Worker.
- No shared secret, environment variable, or client-side credential is required.

## Diagnostic

After deployment, open:

`https://YOUR-WORKER-DOMAIN/__hax/diagnostics`

A healthy response should contain:
- `ok: true`
- `upstreamStatus: 200`
- `upstreamService: "HAX_RESELLER"`
- `secretRequired: false`

## Deploy while keeping the existing workers.dev name

The included `wrangler.jsonc` sets the Worker name to `hax`, the static-assets binding to `ASSETS`, and runs the Worker first for API paths.

Deploy from the repository root with Wrangler:

```bash
npx wrangler login
npx wrangler deploy
```

This updates the Worker named `hax` in the Cloudflare account you authenticate to. The static files are uploaded from the repository root.

## Alternative: Cloudflare Pages

Use Git integration (not the dashboard Direct Upload route for Functions): connect this repository, select branch `hax-cloudflare-complete-fix`, leave the build command empty, and set the output directory to `.`. The `_worker.js` file is in the output directory for Pages Advanced Mode. Pages will use its built-in `ASSETS` binding.

## Security notes

This is deliberately a no-secret public visitor bridge. The Worker trusts the IP inserted by Cloudflare's edge and does not accept a caller-supplied proxy IP header. Visitor IDs are pseudonymous first-party random IDs, not device fingerprints. Administrative and reseller endpoints still require their existing backend authentication. Never add a Railway secret to client-side files.
