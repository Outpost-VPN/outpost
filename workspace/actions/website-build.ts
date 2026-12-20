import { cp, mkdir, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { copies } from "../../source/applications/website/src/content.ts";
import { href, locales, origin, pages, releasesApi, repositorySlug, type Locale, type Page } from "../../source/applications/website/src/config.ts";
import { renderNotFound, renderPage } from "../../source/applications/website/src/render.ts";

const monorepoRoot = resolve(import.meta.dir, "../..");
export const root = join(monorepoRoot, "source/applications/website");
export const dist = resolve(process.env.OUTPOST_WEBSITE_DIST ?? join(monorepoRoot, "workspace/releases/builds/website"));

export async function build(): Promise<void> {
	await rm(dist, { recursive: true, force: true });
	await mkdir(dist, { recursive: true });
	await cp(join(root, "assets"), join(dist, "assets"), {
		recursive: true,
		filter: (path) => !basename(path).startsWith(".manifest") && !path.startsWith(join(root, "assets/brand")),
	});
	await cp(join(root, "assets/brand"), dist, {
		recursive: true,
		filter: (path) => !basename(path).startsWith(".manifest"),
	});
	await cp(join(root, "_headers"), join(dist, "_headers"));

	for (const locale of locales) {
		for (const page of pages) {
			const target = file(locale, page);
			await mkdir(dirname(target), { recursive: true });
			await Bun.write(target, renderPage(locale, page));
		}
	}

	await Bun.write(join(dist, "404.html"), renderNotFound());
	await Bun.write(join(dist, "install.sh"), installer());
	await Bun.write(join(dist, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`);
	await Bun.write(join(dist, "sitemap.xml"), sitemap());
	const docsRedirects = locales.map((locale) => {
		const prefix = locale.id === "en" ? "" : `/${locale.id}`;
		return `${prefix}/docs ${prefix}/docs/how-it-works/ 301\n${prefix}/docs/ ${prefix}/docs/how-it-works/ 301`;
	}).join("\n");
	await Bun.write(join(dist, "_redirects"), `/en / 301\n/en/ / 301\n/en/* /:splat 301\n${docsRedirects}\n`);
	await Bun.write(join(dist, "manifest.webmanifest"), JSON.stringify({
		name: "Outpost VPN",
		short_name: "Outpost",
		description: copies.en.meta.description,
		start_url: "/",
		display: "standalone",
		background_color: "#fbfaf7",
		theme_color: "#0752d6",
		icons: [
			{ src: "/favicon-v2.png", sizes: "512x512", type: "image/png" },
			{ src: "/favicon-v2-32.png", sizes: "32x32", type: "image/png" },
		],
	}, null, 2));

	console.log(`Built ${locales.length * pages.length} static pages in ${dist}`);
}

function file(locale: Locale, page: Page): string {
	const route = href(locale.id, page.id);
	return route === "/" ? join(dist, "index.html") : join(dist, route, "index.html");
}

function sitemap(): string {
	const urls = locales.flatMap((locale) => pages.map((page) => `${origin}${href(locale.id, page.id)}`));
	return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((url) => `  <url><loc>${url}</loc></url>`).join("\n")}\n</urlset>\n`;
}

function installer(): string {
	return `#!/bin/sh
set -eu

repository=${repositorySlug}
api="${releasesApi}"

if [ "$(id -u)" -ne 0 ]; then
	echo "Run this installer as root or with sudo" >&2
	exit 1
fi

if ! command -v curl >/dev/null 2>&1; then
	export DEBIAN_FRONTEND=noninteractive
	apt-get update
	apt-get install -y --no-install-recommends ca-certificates curl
fi

work=$(mktemp -d /tmp/outpost-bootstrap.XXXXXX)
trap 'rm -rf "$work"' EXIT INT TERM
releases="$work/releases.json"
installer="$work/bootstrap"

curl -fsSLo "$releases" -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28" "$api"
version=$(sed -n 's/^[[:space:]]*"tag_name":[[:space:]]*"v\\([^"]*\\)".*/\\1/p' "$releases" | head -n 1)

case "$version" in
	""|[!0-9]*|*[!0-9A-Za-z.-]*)
		echo "Could not resolve the latest Outpost release" >&2
		exit 1
		;;
esac

if ! curl -fsSLo "$installer" "https://raw.githubusercontent.com/$repository/v$version/source/packages/host/scripts/bootstrap" &&
   ! curl -fsSLo "$installer" "https://raw.githubusercontent.com/$repository/v$version/source/applications/server/infra/scripts/bootstrap" &&
   ! curl -fsSLo "$installer" "https://raw.githubusercontent.com/$repository/v$version/applications/server/infra/scripts/bootstrap"; then
	curl -fsSLo "$installer" "https://raw.githubusercontent.com/$repository/v$version/infra/scripts/bootstrap"
fi
OUTPOST_VERSION="$version" bash "$installer"
`;
}

if (import.meta.main) await build();
