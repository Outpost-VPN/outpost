import { copies, type Article } from "./content.ts";
import { docPages, href, install, locales, origin, pages, postinstall, repository, type Locale, type Page } from "./config.ts";
import { landing } from "./landing.ts";

const dimensions: Record<string, [number, number]> = {
	"hero-network.webp": [1536, 1024],
	"install-flow.webp": [1942, 809],
	"protocol-paths-v6.webp": [1670, 702],
	"split-tunneling-v4.webp": [1657, 913],
	"client-devices-v3.webp": [1672, 941],
	"trust-boundaries-v3.webp": [1774, 887],
	"outpost-dashboard-en.jpg": [1280, 720],
	"outpost-dashboard-ru.jpg": [1280, 720],
	"outpost-dashboard-zh.jpg": [1280, 720],
	"outpost-dashboard-fa.jpg": [1280, 720],
};

export function renderPage(locale: Locale, page: Page): string {
	const copy = copies[locale.id];
	const url = `${origin}${href(locale.id, page.id)}`;
	const pageTitle = page.id === "home" ? copy.meta.title : `${copy.docs[page.id].title} — Outpost VPN`;
	const description = page.id === "home" ? copy.meta.description : copy.docs[page.id].description;
	const ogImage = `${origin}/og.png`;
	const alternate = locales.map((item) =>
		`<link rel="alternate" hreflang="${item.lang}" href="${origin}${href(item.id, page.id)}">`,
	).join("\n\t\t");
	const ogLocaleAlternates = locales
		.filter((item) => item.id !== locale.id)
		.map((item) => `<meta property="og:locale:alternate" content="${item.ogLocale}">`)
		.join("\n\t\t");
	const structured = page.id === "home" ? `\n\t\t<script type="application/ld+json">${JSON.stringify({
		"@context": "https://schema.org",
		"@type": "SoftwareApplication",
		name: "Outpost VPN",
		applicationCategory: "SecurityApplication",
		operatingSystem: "Ubuntu 24.04 amd64",
		isAccessibleForFree: true,
		license: `${repository}/blob/main/source/applications/server/LICENSE`,
		url: `${origin}/`,
		codeRepository: repository,
	})}</script>` : "";

	return `<!doctype html>
<html lang="${locale.lang}" dir="${locale.dir}">
	<head>
		<meta charset="utf-8">
		<meta name="viewport" content="width=device-width, initial-scale=1">
		<meta name="color-scheme" content="light">
		<meta name="theme-color" content="#0752d6">
		<meta name="description" content="${attr(description)}">
		<meta property="og:type" content="website">
		<meta property="og:site_name" content="Outpost VPN">
		<meta property="og:locale" content="${locale.ogLocale}">
		${ogLocaleAlternates}
		<meta property="og:title" content="${attr(pageTitle)}">
		<meta property="og:description" content="${attr(description)}">
		<meta property="og:url" content="${url}">
		<meta property="og:image" content="${ogImage}">
		<meta property="og:image:type" content="image/png">
		<meta property="og:image:width" content="1200">
		<meta property="og:image:height" content="630">
		<meta property="og:image:alt" content="${attr(pageTitle)}">
		<meta name="twitter:card" content="summary_large_image">
		<meta name="twitter:title" content="${attr(pageTitle)}">
		<meta name="twitter:description" content="${attr(description)}">
		<meta name="twitter:image" content="${ogImage}">
		<meta name="twitter:image:alt" content="${attr(pageTitle)}">
		<link rel="canonical" href="${url}">
		${alternate}
		<link rel="alternate" hreflang="x-default" href="${origin}${href("en", page.id)}">
		<link rel="icon" href="/favicon-v2.png" type="image/png" sizes="512x512">
		<link rel="icon" href="/favicon-v2-32.png" type="image/png" sizes="32x32">
		<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">
		<link rel="manifest" href="/manifest.webmanifest">
		<link rel="stylesheet" href="/assets/site.css">
		<title>${html(pageTitle)}</title>${structured}
		<script type="module" src="/assets/site.js"></script>
	</head>
	<body class="${page.id === "home" ? "home-page" : "docs-page"}">
		${header(locale, page.id)}
		${page.id === "home" ? home(locale) : article(locale, copy.docs[page.id], page.id)}
		${footer(locale)}
	</body>
</html>
`;
}

export function renderNotFound(): string {
	const locale = locales[0]!;
	const copy = copies.en;
	return `<!doctype html>
<html lang="${locale.lang}" dir="${locale.dir}">
	<head>
		<meta charset="utf-8">
		<meta name="viewport" content="width=device-width, initial-scale=1">
		<meta name="color-scheme" content="light">
		<meta name="theme-color" content="#0752d6">
		<meta name="robots" content="noindex">
		<meta name="description" content="${attr(copy.notfound.text)}">
		<link rel="icon" href="/favicon-v2.png" type="image/png" sizes="512x512">
		<link rel="icon" href="/favicon-v2-32.png" type="image/png" sizes="32x32">
		<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">
		<link rel="manifest" href="/manifest.webmanifest">
		<link rel="stylesheet" href="/assets/site.css">
		<title>${html(copy.notfound.title)} — Outpost VPN</title>
		<script type="module" src="/assets/site.js"></script>
	</head>
	<body class="docs-page">
		${header(locale, "home")}
		<main class="not-found"><p class="eyebrow">404</p><h1>${html(copy.notfound.title)}</h1><p>${html(copy.notfound.text)}</p><a class="button" href="/">${html(copy.notfound.action)}</a></main>
		${footer(locale)}
	</body>
</html>
`;
}

const uiStrings: Record<Locale["id"], { postinstallLabel: string }> = {
	en: { postinstallLabel: "Post-install script URL · Latest signed release" },
	ru: { postinstallLabel: "URL скрипта установки · Последний подписанный релиз" },
	zh: { postinstallLabel: "安装脚本 URL · 最新签名版本" },
	fa: { postinstallLabel: "نشانی اسکریپت نصب · آخرین نسخهٔ امضاشده" },
};

function header(locale: Locale, pageId: Page["id"]): string {
	const copy = copies[locale.id];
	const home = href(locale.id, "home");
	const docsActive = pages.find((page) => page.id === pageId)?.docs === true;
	const docsState = docsActive ? " class=\"is-active\" aria-current=\"true\"" : "";
	const mobileLangs = locales.map((item) =>
		`<a lang="${item.lang}" dir="${item.dir}" href="${href(item.id, pageId)}"${item.id === locale.id ? " aria-current=\"page\"" : ""}><span class="language-flag" aria-hidden="true">${item.flag}</span><span>${html(item.short)}</span></a>`,
	).join("");
	return `<header class="site-header">
		<div class="header-identity"><a class="brand" href="${home}" aria-label="Outpost VPN — ${attr(copy.common.home)}"><img src="/assets/images/outpost-mark.png" width="512" height="512" alt=""><span>Outpost VPN</span></a></div>
		<nav class="desktop-nav" aria-label="${attr(copy.nav.menu)}">
			<a href="${href(locale.id, "how")}"${docsState}>${html(copy.nav.docs)}</a><a href="${repository}">${html(copy.nav.github)}</a>
		</nav>
		<div class="header-actions">${language(locale, pageId)}<a class="button button-small" href="${href(locale.id, "install")}">${html(copy.nav.install)}</a></div>
		<details class="mobile-menu"><summary>${html(copy.nav.menu)}</summary><nav><a href="${href(locale.id, "how")}"${docsState}>${html(copy.nav.docs)}</a><a href="${repository}">${html(copy.nav.github)}</a><a class="mobile-install" href="${href(locale.id, "install")}">${html(copy.nav.install)}</a><div class="mobile-languages" aria-label="${attr(copy.common.language)}">${mobileLangs}</div></nav></details>
	</header>`;
}

function language(locale: Locale, pageId: Page["id"]): string {
	return `<details class="language"><summary aria-label="${attr(copies[locale.id].common.language)}"><span class="language-current"><span class="language-flag" aria-hidden="true">${locale.flag}</span><span>${html(locale.label)}</span></span></summary><div>${locales.map((item) => `<a lang="${item.lang}" dir="${item.dir}" href="${href(item.id, pageId)}"${item.id === locale.id ? " aria-current=\"page\"" : ""}><span class="language-option"><span class="language-flag" aria-hidden="true">${item.flag}</span><span>${html(item.label)}</span></span><small>${html(item.short)}</small></a>`).join("")}</div></details>`;
}

function home(locale: Locale): string {
	const copy = copies[locale.id];
	const l = landing[locale.id];
	return `<main>
		<section class="chapter hero" aria-labelledby="hero-title">
			<div class="hero-copy"><p class="eyebrow">${html(l.hero.eyebrow)}</p><h1 id="hero-title">${titleLines(l.hero.title)}</h1><p class="lead">${html(l.hero.text)}</p><div class="actions"><a class="button" href="${href(locale.id, "install")}">${html(l.hero.primary)}</a><a class="button button-ghost" href="${href(locale.id, "how")}">${html(l.hero.secondary)}</a></div><ul class="hero-proof">${l.hero.proof.map((item) => `<li>${html(item)}</li>`).join("")}</ul></div>
			<div class="hero-visual visual">${image("hero-network.webp", "", false)}</div>
		</section>

		<section class="chapter chapter-blue install" id="works" aria-labelledby="install-title">
			<div class="section-heading"><p class="eyebrow">${html(l.install.eyebrow)}</p><h2 id="install-title">${titleLines(l.install.title)}</h2></div>
			<div class="install-setup"><p class="lead">${html(l.install.text)}</p><div class="install-url"><span>${html(uiStrings[locale.id].postinstallLabel)}</span><div><code dir="ltr">${html(postinstall)}</code><button type="button" data-copy="${attr(postinstall)}" data-copy-label="${attr(copy.common.copy)}" data-copied-label="${attr(copy.common.copied)}">${html(copy.common.copy)}</button></div></div></div>
			<div class="install-flow"><div class="wide-visual">${image("install-flow.webp", "", true)}</div><ol class="step-grid">${l.install.steps.map((step, index) => `<li><span class="step-number">0${index + 1}</span><div><h3>${html(step.title)}</h3><p>${html(step.text)}</p>${index === 0 ? `<span class="step-requirement">${html(l.install.requirement)}</span>` : ""}</div></li>`).join("")}</ol></div>
		</section>

		<section class="chapter chapter-blue panel" id="admin" aria-labelledby="panel-title">
			<div class="panel-heading"><div><p class="eyebrow">${html(l.panel.eyebrow)}</p><h2 id="panel-title">${titleLines(l.panel.title)}</h2></div><div><p class="lead">${html(l.panel.text)}</p><ul class="panel-proof">${l.panel.points.map((item) => `<li>${html(item)}</li>`).join("")}</ul></div></div>
			<div class="panel-window">${image(dashboard(locale), l.panel.imageAlt, true)}</div>
		</section>

		<section class="chapter chapter-light clients" id="apps" aria-labelledby="clients-title">
			<div class="feature-heading"><p class="eyebrow">${html(l.clients.eyebrow)}</p><h2 id="clients-title">${titleLines(l.clients.title)}</h2></div>
			<div class="feature-row"><p class="lead">${html(l.clients.text)}</p><div class="clients-visual visual">${image("client-devices-v3.webp", "", true)}<ul class="platforms">${l.clients.platforms.map((item) => `<li>${html(item)}</li>`).join("")}</ul></div></div>
		</section>

		<section class="chapter chapter-blue blocking" id="protocols" aria-labelledby="blocking-title">
			<div class="feature-heading"><p class="eyebrow">${html(l.blocking.eyebrow)}</p><h2 id="blocking-title">${titleLines(l.blocking.title)}</h2></div>
			<div class="feature-row"><p class="lead">${html(l.blocking.text)}</p><div class="blocking-visual visual">${image("protocol-paths-v6.webp", "", true)}</div></div>
		</section>

		<section class="chapter chapter-blue sync" id="why" aria-labelledby="sync-title">
			<div class="split-copy"><div><p class="eyebrow">${html(l.sync.eyebrow)}</p><h2 id="sync-title">${titleLines(l.sync.title)}</h2><p class="lead">${html(l.sync.text)}</p></div><div class="accent-copy"><h3>${titleLines(l.sync.accent)}</h3><p>${html(l.sync.accentText)}</p></div></div>
			<div class="sync-visual visual">${image("split-tunneling-v4.webp", "", true)}</div>
		</section>

		<section class="chapter chapter-blue trust" aria-labelledby="trust-title">
			<div class="section-heading centered"><p class="eyebrow">${html(l.trust.eyebrow)}</p><h2 id="trust-title">${titleLines(l.trust.title)}</h2></div>
			<div class="trust-visual">${image("trust-boundaries-v3.webp", "", true)}</div><div class="trust-grid">${l.trust.points.map((point) => `<article><h3>${html(point.title)}</h3><p>${html(point.text)}</p></article>`).join("")}</div>
		</section>
	</main>`;
}

function article(locale: Locale, data: Article, pageId: Page["id"]): string {
	const copy = copies[locale.id];
	return `<main class="article-shell"><aside class="docs-nav">${docPages.map((page) => `<a href="${href(locale.id, page.id)}"${pageId === page.id ? " aria-current=\"page\"" : ""}>${html(copy.docs[page.id as keyof typeof copy.docs].title)}</a>`).join("")}</aside><article class="article"><p class="eyebrow">${html(data.eyebrow)}</p><h1>${html(data.title)}</h1><p class="article-lead">${html(data.description)}</p>${data.sections.map((section) => `<section><h2>${html(section.title)}</h2>${section.text.map((text) => `<p>${html(text)}</p>`).join("")}${section.bullets ? `<ul>${section.bullets.map((item) => `<li>${html(item)}</li>`).join("")}</ul>` : ""}${section.commands?.map((id) => command(snippet(id), copy.common.copy, copy.common.copied)).join("") ?? ""}${section.note ? `<aside class="note">${html(section.note)}</aside>` : ""}</section>`).join("")}</article></main>`;
}

function snippet(id: "postinstall" | "ssh" | "install"): string {
	if (id === "postinstall") return postinstall;
	if (id === "ssh") return "ssh root@SERVER_IP";
	return install;
}

function command(value: string, copyLabel: string, copiedLabel: string): string {
	return `<div class="command"><code dir="ltr">${html(value)}</code><button type="button" data-copy="${attr(value)}" data-copy-label="${attr(copyLabel)}" data-copied-label="${attr(copiedLabel)}">${html(copyLabel)}</button></div>`;
}

function footer(locale: Locale): string {
	const copy = copies[locale.id];
	return `<footer class="site-footer"><a class="brand" href="${href(locale.id, "home")}"><img src="/assets/images/outpost-mark.png" width="512" height="512" alt=""><span>Outpost VPN</span></a><nav><a href="${href(locale.id, "how")}">${html(copy.nav.docs)}</a><a href="${repository}">${html(copy.nav.github)}</a><a href="${href(locale.id, "privacy")}">${html(copy.footer.privacy)}</a></nav><p><span dir="ltr">© 2026 Outpost VPN · ${html(copy.footer.license)}</span></p></footer>`;
}

function image(file: string, altText: string, lazy: boolean): string {
	const [width, height] = dimensions[file]!;
	return `<img src="/assets/images/${file}" width="${width}" height="${height}" alt="${attr(altText)}"${lazy ? " loading=\"lazy\" decoding=\"async\"" : " fetchpriority=\"high\""}>`;
}

function dashboard(locale: Locale): string {
	return `outpost-dashboard-${locale.id}.jpg`;
}

function titleLines(value: string): string {
	const parts = value.split(/(?<=[.!?؟])\s+|(?<=。)\s*/u).filter(Boolean);
	return parts.map((part) => `<span>${html(part)}</span>`).join(" ");
}

function html(value: string): string {
	return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function attr(value: string): string {
	return html(value).replaceAll('"', "&quot;");
}
