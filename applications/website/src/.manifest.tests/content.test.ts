import { describe, expect, test } from "bun:test";
import { exists } from "node:fs/promises";
import { copies } from "../content";
import { href, install, locales, origin, pages, postinstall, releasesApi, repositorySlug } from "../config";
import { landing } from "../landing";

describe("localized content", () => {
  test("every locale has every content page", () => {
    const contentPages = pages.filter((page) => page.id !== "home");
    for (const locale of locales) {
      expect(Object.keys(copies[locale.id].docs).sort()).toEqual(contentPages.map((page) => page.id).sort());
      expect(copies[locale.id].benefits.items).toHaveLength(6);
      expect(copies[locale.id].steps.items).toHaveLength(3);
      expect(copies[locale.id].faq.items.length).toBeGreaterThanOrEqual(5);
	  expect(landing[locale.id].install.steps).toHaveLength(3);
	  expect(landing[locale.id].panel.points).toHaveLength(3);
	  expect(landing[locale.id].clients.platforms).toHaveLength(5);
	  expect(landing[locale.id].sync.title.length).toBeGreaterThan(10);
	  expect(landing[locale.id].sync.accentText.length).toBeGreaterThan(20);
	  expect(landing[locale.id].compare.question).toContain("3x-ui");
    }
  });

  test("public copy contains no legacy brand", () => {
    expect(JSON.stringify(copies).toLowerCase()).not.toContain("matreshka");
    expect(postinstall).toBe(`${origin}/install.sh`);
	 expect(install).toContain(postinstall);
	 expect(releasesApi).toContain(`/repos/${repositorySlug}/releases`);
  });

  test("routes are unique per locale", () => {
    const routes = locales.flatMap((locale) => pages.map((page) => href(locale.id, page.id)));
    expect(new Set(routes).size).toBe(locales.length * pages.length);
  });
});
