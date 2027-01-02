import { openSync, writeSync, closeSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const [output, seconds = '90'] = process.argv.slice(2);
if (!output || !Number.isFinite(Number(seconds)) || Number(seconds) < 5) {
  throw new Error('Usage: node capture.mjs OUTPUT.jsonl [SECONDS]');
}
const file = openSync(output, 'wx', 0o600);
const deadline = Date.now() + Number(seconds) * 1000;
let logCount = 0;
const record = (kind, data) => writeSync(file, JSON.stringify({
  time: new Date().toISOString(), kind, data,
}) + '\n');
const redact = text => text
  .replace(/Bearer\s+\S+/gi, 'Bearer <redacted>')
  .replace(/\/s\/[^\s/?"']+/g, '/s/<redacted>')
  .replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '<uuid>');

const controller = (process.env.OUTPOST_CONTROLLER || 'http://127.0.0.1:9090').replace(/\/+$/, '');
const controllerUrl = new URL(controller);
const wsProtocol = controllerUrl.protocol === 'https:' ? 'wss:' : 'ws:';
const BUILTIN_PROXIES = new Set(['DIRECT', 'REJECT', 'REJECT-DROP', 'PASS', 'COMPATIBLE']);

const socket = new WebSocket(`${wsProtocol}//${controllerUrl.host}${controllerUrl.pathname.replace(/\/+$/, '')}/logs?level=warning`);
socket.addEventListener('open', () => record('log-stream', 'connected'));
socket.addEventListener('error', () => record('log-stream', 'error'));
socket.addEventListener('message', event => {
  if (logCount++ < 2000) record('warning', redact(String(event.data)));
});

record('start', { seconds: Number(seconds), configurationChanged: false });
try {
  while (Date.now() < deadline) {
    for (const path of ['/proxies', '/connections']) {
      try {
        const response = await fetch(controller + path, {
          signal: AbortSignal.timeout(2000),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const value = await response.json();
        if (path === '/proxies') {
          const proxies = value.proxies ?? {};
          const entries = Object.entries(proxies)
            .filter(([name, proxy]) => !BUILTIN_PROXIES.has(name) && proxy && typeof proxy === 'object')
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([name, proxy]) => [name, {
              type: proxy.type,
              now: proxy.now,
              alive: proxy.alive,
              history: proxy.history?.slice(-2),
            }]);
          record('proxies', Object.fromEntries(entries));
        } else {
          const groups = {};
          for (const connection of value.connections ?? []) {
            const key = connection.chains?.join(' > ') ?? '';
            const group = groups[key] ??= { count: 0, download: 0, upload: 0 };
            group.count++;
            group.download += connection.download ?? 0;
            group.upload += connection.upload ?? 0;
          }
          record('traffic', { downloadTotal: value.downloadTotal,
            uploadTotal: value.uploadTotal, groups });
        }
      } catch (error) {
        record('api-error', { path, error: error.message });
      }
    }
    await delay(Math.min(5000, Math.max(0, deadline - Date.now())));
  }
} finally {
  socket.close();
  record('complete', { logCount });
  closeSync(file);
}
console.log(JSON.stringify({ output, logCount }));
process.exit(0); // The embedded controller may never acknowledge WS close.
