# Website agent guidance

The public Equinox Local and Equinox Browser site lives in this directory. Follow the [root AGENTS.md](../AGENTS.md) as well.

## Content and design

- Keep English and Turkish routes, shared labels and policy translations consistent. Public copy must accurately describe the current product and its security/privacy boundaries.
- Preserve the existing design system and accessible, responsive HTML/CSS. Astro generates static pages using Tailwind CSS; do not ship client JavaScript, analytics, trackers, remote fonts, ad scripts or third-party scripts.
- Keep the canonical privacy policy at `https://local.sametbasbug.com/privacy/` and its existing Chrome Web Store URL `https://local.sametbasbug.dev/privacy/` directly available, sourced from `src/content/en/privacy.html`. The released Store reviewer fixture also requires the original `.dev/reviewer/` routes. Reviewer assets under `site/reviewer/` are public; never include private credentials or machine data.

## Source and distribution

- Astro routes are in `src/pages/`, shared UI in `src/components/` and `src/layouts/`, localized copy in `src/content/`, shared metadata in `src/data/` and styles in `src/styles/`. `site/` contains pass-through assets; never edit or commit generated `dist/`.
- Preserve Worker `equinox-local-site` and both Custom Domains (`local.sametbasbug.com` and the compatibility host `local.sametbasbug.dev`) in `wrangler.jsonc`. Cloudflare production builds canonical `main` from `website/`; do not create a second Worker or source repository. Keep the no-tracking site's Disable RUM configuration active.
- Preserve Worker security headers, restricted release-asset proxy and non-cacheable bootstrap responses in `src/index.js`.
- Public installation uses the signed Main delivery model in [updates.md](../docs/updates.md). Keep installer/verifier mirrors in `site/downloads/updates/` byte-identical to canonical scripts, and preserve older pinned verifiers and archival Stable manifests. Do not replace historical files to match current version labels.
- Update visible version labels through `npm run release:set-version -- <semver>` only when appropriate for the product version; the signed Main selector is independent of numbered releases.

## Development and verification

Use Node pinned in `.node-version` and npm pinned in `package.json`. From `website/`:

- `npm ci` and `npm run dev` for local development.
- `npm run check` for the existing build and integrity checks.
- `npm run deploy:dry` for Worker packaging without deployment.
- Production normally follows Cloudflare Workers Builds; `npm run deploy` actually publishes and is not a verification command. Deploy manually only with maintainer authorization.

Keep changes focused and clean up temporary build output. For instruction-only edits, validate the text and references; no local build or deployment is necessary.
