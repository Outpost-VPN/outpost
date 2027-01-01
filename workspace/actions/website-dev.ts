import { extname, join, normalize, sep } from "node:path";
import { build, dist } from "./website-build.ts";

await build();

const args = Bun.argv.slice(2);
const portIndex = args.indexOf("--port");
const hostIndex = args.indexOf("--host");
const rawPort = portIndex >= 0 && args[portIndex + 1] && !args[portIndex + 1]!.startsWith("--") ? args[portIndex + 1] : process.env.PORT ?? "4173";
const parsedPort = Number(rawPort);
const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 4173;
const hostname = hostIndex >= 0 && args[hostIndex + 1] && !args[hostIndex + 1]!.startsWith("--") ? args[hostIndex + 1]! : "127.0.0.1";

const mime: Record<string, string> = {
	".css": "text/css; charset=utf-8",
	".html": "text/html; charset=utf-8",
	".jpg": "image/jpeg",
	".js": "text/javascript; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".png": "image/png",
	".sh": "text/plain; charset=utf-8",
	".svg": "image/svg+xml",
	".txt": "text/plain; charset=utf-8",
	".webmanifest": "application/manifest+json; charset=utf-8",
	".webp": "image/webp",
	".xml": "application/xml; charset=utf-8",
};

interface RedirectRule {
	from: string;
	to: string;
	status: number;
	splat: boolean;
	prefix: string;
}

async function loadRedirects(rootDir: string): Promise<RedirectRule[]> {
	const file = Bun.file(join(rootDir, "_redirects"));
	if (!await file.exists()) return [];
	const text = await file.text();
	const rules: RedirectRule[] = [];
	for (const rawLine of text.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith("#")) continue;
		const [from, to, rawStatus] = line.split(/\s+/);
		const status = rawStatus ? Number(rawStatus) : 302;
		if (!from || !to || !Number.isInteger(status) || status < 300 || status >= 400) continue;
		const splat = from.endsWith("/*");
		rules.push({ from, to, status, splat, prefix: splat ? from.slice(0, -1) : from });
	}
	return rules;
}

function matchRedirect(rules: RedirectRule[], pathname: string, search: string): Response | null {
	for (const rule of rules) {
		if (rule.splat) {
			if (pathname.startsWith(rule.prefix)) {
				const target = rule.to.replace(":splat", pathname.slice(rule.prefix.length));
				const safeTarget = target.startsWith("/") ? `/${target.replace(/^\/+/, "")}` : `/${target}`;
				return new Response(null, { status: rule.status, headers: { location: `${safeTarget}${search}` } });
			}
		} else if (pathname === rule.from) {
			return new Response(null, { status: rule.status, headers: { location: `${rule.to}${search}` } });
		}
	}
	return null;
}

const redirects = await loadRedirects(dist);

const server = Bun.serve({
	port,
	hostname,
	async fetch(request) {
		const url = new URL(request.url);
		const redirect = matchRedirect(redirects, url.pathname, url.search);
		if (redirect) return redirect;
		let decoded: string;
		try {
			decoded = decodeURIComponent(url.pathname);
		} catch {
			return new Response("Bad Request", { status: 400 });
		}
		const requested = decoded.endsWith("/") ? `${decoded}index.html` : decoded;
		const relative = normalize(requested).replace(/^[/\\]+/, "");
		let path = join(dist, relative);
		const prefix = dist.endsWith(sep) ? dist : dist + sep;
		if (path !== dist && !path.startsWith(prefix)) return new Response("Forbidden", { status: 403 });
		let file = Bun.file(path);
		if (!await file.exists() && !extname(path)) {
			path = join(path, "index.html");
			file = Bun.file(path);
		}
		if (!await file.exists()) return new Response(Bun.file(join(dist, "404.html")), { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
		return new Response(file, { headers: { "content-type": mime[extname(path)] ?? "application/octet-stream" } });
	},
});

console.log(`Outpost preview: ${server.url}`);
