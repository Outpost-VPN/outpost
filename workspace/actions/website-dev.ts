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

const server = Bun.serve({
	port,
	hostname,
	async fetch(request) {
		const url = new URL(request.url);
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
