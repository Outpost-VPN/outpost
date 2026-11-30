# Outpost VPN Website

The public website and compact product documentation for
[Outpost](https://github.com/Outpost-VPN/outpost-vpn-server). The interface is
rendered as semantic HTML with CSS and a tiny progressive-enhancement script,
then deployed as static files to Cloudflare Pages. All marketing and
documentation content is present in the generated HTML for search indexing and
works without client-side JavaScript.

## Development

```bash
bun install --frozen-lockfile
bun run dev
```

The local site runs at <http://localhost:4173>.

## Verification

```bash
bun run check
```

The production output is written to `dist/`. English uses canonical unprefixed
URLs; Russian, Simplified Chinese, and Persian use `/ru/`, `/zh/`, and `/fa/`.

## Production deployment

The canonical deployment workflow is **local verification and build, followed
by a Git push with the generated `dist/` directory**. Do not push source-only
website changes to production: always run the deployment command from `main`:

```bash
bun run deploy -- "Describe the change"
```

The command refuses to deploy when local `main` is behind `origin/main`,
installs the frozen dependency set, runs all checks, regenerates `dist/`,
commits the source and production output together, and pushes them to GitHub.
Cloudflare Pages then publishes the committed `dist/` directory.

Cloudflare Pages settings:

- Production branch: `main`
- Build command: `bun run build` (publishes the committed build on Cloudflare)
- Output directory: `dist`
- Environment variable: `BUN_VERSION=1.3.13`

Cloudflare sets `CF_PAGES=1`; in that environment `bun run build` only verifies
that `dist/index.html` exists. The production HTML and assets are generated
exclusively by the local deployment command above.

## License

GNU AGPL-3.0-only.
