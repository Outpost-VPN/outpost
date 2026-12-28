import { cp, mkdir, rm } from "node:fs/promises";
import { basename, dirname, join, resolve, sep } from "node:path";
import { copies } from "../../source/applications/website/src/content.ts";
import { href, locales, origin, pages, repositorySlug, type Locale, type Page } from "../../source/applications/website/src/config.ts";
import { renderNotFound, renderPage } from "../../source/applications/website/src/render.ts";

const monorepoRoot = resolve(import.meta.dir, "../..");
export const root = join(monorepoRoot, "source/applications/website");
export const dist = resolve(process.env.OUTPOST_WEBSITE_DIST ?? join(monorepoRoot, "workspace/releases/builds/website"));

export async function build(): Promise<void> {
	await rm(dist, { recursive: true, force: true });
	await mkdir(dist, { recursive: true });
	const brandDir = join(root, "assets", "brand");
	await cp(join(root, "assets"), join(dist, "assets"), {
		recursive: true,
		filter: (path) => !basename(path).startsWith(".manifest") && path !== brandDir && !path.startsWith(`${brandDir}${sep}`),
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
	await Bun.write(join(dist, "_redirects"), `/en / 301\n/en/ / 301\n/en/* /:splat 301\n/og.svg /og.png 301\n${docsRedirects}\n`);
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
	const entries = locales.flatMap((locale) =>
		pages.map((page) => {
			const loc = `${origin}${href(locale.id, page.id)}`;
			const alternates = [
				...locales.map((item) => `    <xhtml:link rel="alternate" hreflang="${item.lang}" href="${origin}${href(item.id, page.id)}"/>`),
				`    <xhtml:link rel="alternate" hreflang="x-default" href="${origin}${href("en", page.id)}"/>`,
			].join("\n");
			return `  <url>\n    <loc>${loc}</loc>\n${alternates}\n  </url>`;
		}),
	);
	return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join("\n")}\n</urlset>\n`;
}

function installer(): string {
	return `#!/bin/sh
set -eu

repository=${repositorySlug}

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
trap 'rm -rf "$work"' EXIT
trap 'rm -rf "$work"; exit 130' INT
trap 'rm -rf "$work"; exit 143' TERM
installer="$work/bootstrap"

latest=$(curl -fsSL --proto '=https' --proto-redir '=https' -o /dev/null -w '%{url_effective}' "https://github.com/$repository/releases/latest")
tag=\${latest##*/}
version=\${tag#v}

case "$tag:$version" in
	v*:[0-9]*)
		case "$version" in
			*[!0-9A-Za-z.-]*)
				echo "Could not resolve the latest Outpost release" >&2
				exit 1
				;;
		esac
		;;
	*)
		echo "Could not resolve the latest Outpost release" >&2
		exit 1
		;;
esac

if ! curl -fsSL --proto '=https' --proto-redir '=https' -o "$installer" "https://raw.githubusercontent.com/$repository/v$version/source/packages/host/scripts/bootstrap"; then
	curl -fsSL --proto '=https' --proto-redir '=https' -o "$installer" "https://raw.githubusercontent.com/$repository/v$version/source/applications/server/infra/scripts/bootstrap"
fi
OUTPOST_VERSION="$version" bash "$installer"
`;
}

if (import.meta.main) await build();
