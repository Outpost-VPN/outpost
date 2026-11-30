import { describe, expect, test } from "bun:test";
import { exists } from "node:fs/promises";
import { join } from "node:path";
import { root } from "../build";
import { href, locales, origin, pages, releasesApi } from "../../src/config";
import { landing } from "../../src/landing";

describe("production output", () => {
  test("contains every localized page", async () => {
    for (const locale of locales) {
      for (const page of pages) {
        const route = href(locale.id, page.id);
        const file = route === "/" ? "dist/index.html" : `dist${route}index.html`;
        expect(await exists(join(root, file))).toBe(true);
      }
    }
  });

	test("contains static platform files", async () => {
		for (const file of ["dist/assets/site.css", "dist/assets/site.js", "dist/assets/images/hero-network.webp", "dist/assets/images/protocol-paths-v6.webp", "dist/assets/images/split-tunneling-v4.webp", "dist/favicon-v2.png", "dist/favicon-v2-32.png", "dist/apple-touch-icon.png", "dist/install.sh", "dist/404.html", "dist/_headers", "dist/_redirects", "dist/robots.txt", "dist/sitemap.xml"]) {
      expect(await exists(join(root, file))).toBe(true);
    }
    expect(await Bun.file(join(root, "dist/sitemap.xml")).text()).toContain(origin);
		const installer = await Bun.file(join(root, "dist/install.sh")).text();
		expect(installer).toContain(`api="${releasesApi}"`);
		expect(installer).toContain('"tag_name"');		expect(installer).toContain('bootstrap="https://raw.githubusercontent.com/$repository/v$version/infra/scripts/bootstrap"');
		expect(installer).toContain('OUTPOST_VERSION="$version"');
		expect(installer).not.toContain("/releases/latest");
		expect(installer).not.toContain("0.1.0-rc.17");
		const index = await Bun.file(join(root, "dist/index.html")).text();
		expect(index).toContain('href="/favicon-v2.png"');
		expect(index).toContain('href="/apple-touch-icon.png"');
  });

	test("marks Docs active throughout documentation", async () => {
		const output = await Bun.file(join(root, "dist/docs/install/index.html")).text();
		expect(output).toContain('href="/docs/how-it-works/" class="is-active" aria-current="true">Docs</a>');
	});

	 test("home pages contain indexable content without client rendering", async () => {
		for (const locale of locales) {
			const route = href(locale.id, "home");
			const file = route === "/" ? "dist/index.html" : `dist${route}index.html`;
			const output = await Bun.file(join(root, file)).text();
			expect(output).toContain("<main>");
			expect(output).toContain("<h1");
			expect(output).toContain(landing[locale.id].hero.title.split(".")[0]!);
			expect(output).not.toContain("/assets/app.js");
		}
	 });

	test("orders setup, web admin, connection delivery, protocols, routing, and trust", async () => {
		const output = await Bun.file(join(root, "dist/index.html")).text();
		const install = output.indexOf('class="chapter chapter-blue install"');
		const panel = output.indexOf('class="chapter chapter-blue panel"');
		const clients = output.indexOf('class="chapter chapter-light clients"');
		const blocking = output.indexOf('class="chapter chapter-blue blocking"');
		const sync = output.indexOf('class="chapter chapter-blue sync"');
		const trust = output.indexOf('class="chapter chapter-blue trust"');
		expect(install).toBeGreaterThan(-1);
		expect(panel).toBeGreaterThan(install);
		expect(clients).toBeGreaterThan(panel);
		expect(blocking).toBeGreaterThan(clients);
		expect(sync).toBeGreaterThan(blocking);
		expect(trust).toBeGreaterThan(sync);
		expect(output).not.toContain('class="chapter chapter-light compare"');
		expect(output).not.toContain('class="chapter chapter-light faq"');
		expect(output).not.toContain('class="cta-chapter"');
		expect(output).not.toContain("Encrypted backup");
	});
});
