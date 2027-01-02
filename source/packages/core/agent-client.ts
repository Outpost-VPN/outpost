import { createConnection } from "node:net";
import { config } from "./config";

export async function callAgent(request: { action: string; payload: Record<string, unknown> }, socketPath = config.agentSocket, signal?: AbortSignal) {
  signal?.throwIfAborted();
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const socket = createConnection(socketPath);
    const chunks: Buffer[] = [];
    const timeout = request.action === "network.ping" ? 40_000 : request.action === "telemetry.read" ? 4_000 : request.action === "backup.export" ? 120_000 : request.action === "setup.finalize" || request.action === "update.apply" || request.action === "backup.restore"
      ? 180_000
      : request.action === "engine.update" ? 240_000 : 30_000;
    socket.setTimeout(timeout);
    const abort = () => socket.destroy(new Error("root-agent request cancelled"));
    signal?.addEventListener("abort", abort, {once: true});
    socket.once("close", () => signal?.removeEventListener("abort", abort));
    if (signal?.aborted) abort();
    // Bun closes the readable side after net.Socket.end(), so a delayed agent
    // reply is lost. The newline terminates the request without half-closing it.
    socket.on("connect", () => socket.write(`${JSON.stringify(request)}\n`));
    socket.on("data", (chunk) => { chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)); });
    socket.on("end", () => {
      const response = Buffer.concat(chunks).toString("utf8");
      if (!response.trim()) {
        reject(new Error("root-agent закрыл соединение без ответа"));
        return;
      }
      try {
        const parsed = JSON.parse(response) as { ok: boolean; error?: string } & Record<string, unknown>;
        if (!parsed.ok) reject(new Error(parsed.error ?? "root-agent отклонил операцию"));
        else resolve(parsed);
      } catch {
        reject(new Error("root-agent вернул некорректный ответ"));
      }
    });
    socket.on("timeout", () => socket.destroy(new Error(`root-agent не ответил за ${timeout / 1000} секунд`)));
    socket.on("error", reject);
  });
}
