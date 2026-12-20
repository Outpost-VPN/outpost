# Outpost VPN Website

The public website and compact product documentation for
[Outpost](https://github.com/Outpost-VPN/outpost). The interface is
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

The default output is `workspace/releases/builds/website/` relative to the repository root. Set `OUTPOST_WEBSITE_DIST` only to a disposable output directory: the build replaces it. English uses canonical unprefixed
URLs; Russian, Simplified Chinese, and Persian use `/ru/`, `/zh/`, and `/fa/`.

## Production deployment

Local verification does not deploy. The generated site is ignored by Git.
Before publishing, verify that the host builds from `source/applications/website/`
and serves the configured output, rather than expecting a committed `dist/`.
Do not run `bun run deploy` for verification: it stages changes across the
shared repository and pushes to `main`.

## License

GNU AGPL-3.0-only.
