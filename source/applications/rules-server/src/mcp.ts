import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { feedRouteRuleSchema } from "@outpost/shared/route-subscription";
import pkg from "../package.json";
import type { ApiScope, Principal, RulesAuth } from "./auth";
import { RulesError, type RulesStore } from "./rules";

type McpResult = { content: Array<{ type: "text"; text: string }> };

function ok(data: unknown): McpResult {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

function requireScope(principal: Principal, scope: ApiScope) {
  if (!principal.scopes.has(scope)) {
    throw new RulesError(403, `Недостаточно прав: требуется scope ${scope}`);
  }
}

export async function handleRulesMcp(request: Request, auth: RulesAuth, rules: RulesStore, origin: string): Promise<Response> {
  const expected = new URL(origin);
  const host = (request.headers.get("host") ?? new URL(request.url).host).toLowerCase();
  const reqOrigin = request.headers.get("origin");
  if (host !== expected.host.toLowerCase() || (reqOrigin !== null && reqOrigin.toLowerCase() !== expected.origin.toLowerCase())) {
    return fail(403, "Invalid MCP host or origin.");
  }
  const bearer = /^Bearer ([^\s]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const principal = bearer ? auth.authenticateApiToken(bearer) : null;
  if (!principal) {
    return fail(401, "Valid API token required.", { "www-authenticate": 'Bearer realm="Outpost Rules MCP"' });
  }
  if (request.method !== "POST") {
    return fail(405, "Use POST for MCP requests.", { allow: "POST" });
  }
  const contentType = (request.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    return fail(415, "Expected application/json body.");
  }
  const maxBodyBytes = 4 * 1024 * 1024;
  const rawLength = request.headers.get("content-length");
  const declaredLength = rawLength !== null && rawLength.trim() !== "" ? Number(rawLength) : NaN;
  if (Number.isFinite(declaredLength) && declaredLength > maxBodyBytes) {
    return fail(413, "MCP request body is too large.");
  }

  let body: unknown;
  const reader = request.body?.getReader();
  if (!reader) {
    return fail(400, "Expected JSON-RPC body.");
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBodyBytes) {
        await reader.cancel().catch(() => {});
        return fail(413, "MCP request body is too large.");
      }
      chunks.push(value);
    }
  } catch {
    return fail(400, "Expected JSON-RPC body.");
  } finally {
    reader.releaseLock();
  }
  if (size === 0) {
    return fail(400, "Expected JSON-RPC body.");
  }
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return fail(400, "Expected JSON-RPC body.");
  }

  const server = new McpServer({ name: "outpost-rules", version: pkg.version });
  const actor = principal.actor;

  server.registerTool("rules_get", {
    title: "Получить правила",
    description: "Читает черновик, активную опубликованную ревизию и признак несохранённых правок. Требует rules:read.",
    annotations: { readOnlyHint: true },
  }, async () => {
    requireScope(principal, "rules:read");
    return ok(rules.state());
  });

  server.registerTool("rules_diff", {
    title: "Сравнить черновик с публикацией",
    description: "Показывает добавленные, удалённые и изменённые правила относительно активной ревизии. Требует rules:read.",
    annotations: { readOnlyHint: true },
  }, async () => {
    requireScope(principal, "rules:read");
    return ok(rules.diff());
  });

  server.registerTool("revisions_list", {
    title: "История ревизий",
    description: "Возвращает последние опубликованные ревизии правил. Требует rules:read.",
    annotations: { readOnlyHint: true },
  }, async () => {
    requireScope(principal, "rules:read");
    return ok({ revisions: rules.revisions() });
  });

  server.registerTool("rule_add", {
    title: "Добавить правило",
    description: "Добавляет правило в черновик (можно указать визуальную группу group). Для доставки на серверы Outpost выполните rules_publish. Требует rules:write.",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    inputSchema: {
      ...feedRouteRuleSchema.shape,
      group: z.string().trim().max(80).optional(),
    },
  }, async (input) => {
    requireScope(principal, "rules:write");
    return ok(rules.add(input, actor));
  });

  server.registerTool("rule_update", {
    title: "Изменить правило",
    description: "Частично обновляет правило в черновике по его id (включая визуальную группу group). Требует rules:write.",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      id: z.string().uuid(),
      action: z.enum(["DIRECT", "PROXY", "BLOCK"]).optional(),
      matcher: z.enum(["DOMAIN", "SUFFIX", "IP_CIDR", "GEOSITE", "GEOIP"]).optional(),
      value: z.string().min(1).max(255).optional(),
      group: z.string().trim().max(80).optional(),
      enabled: z.boolean().optional(),
    },
  }, async ({ id, ...patch }) => {
    requireScope(principal, "rules:write");
    return ok(rules.update(id, patch, actor));
  });

  server.registerTool("rule_delete", {
    title: "Удалить правило",
    description: "Удаляет правило из черновика по его id. Требует rules:write.",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    inputSchema: { id: z.string().uuid() },
  }, async ({ id }) => {
    requireScope(principal, "rules:write");
    return ok(rules.remove(id, actor));
  });

  server.registerTool("rules_reorder", {
    title: "Изменить порядок правил",
    description: "Задаёт полный порядок id всех правил в черновике. Требует rules:write.",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: { ids: z.array(z.string().uuid()) },
  }, async ({ ids }) => {
    requireScope(principal, "rules:write");
    return ok(rules.reorder(ids, actor));
  });

  server.registerTool("rules_import", {
    title: "Импортировать список правил",
    description: "Добавляет или заменяет черновик списком правил. Системные локальные сети и catch-all пропускаются. Требует rules:write.",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    inputSchema: {
      mode: z.enum(["replace", "append"]).default("append"),
      rules: z.array(feedRouteRuleSchema.extend({ group: z.string().trim().max(80).optional() })).max(10_000),
    },
  }, async (input) => {
    requireScope(principal, "rules:write");
    return ok(rules.importRules(input, actor));
  });

  server.registerTool("rules_publish", {
    title: "Опубликовать ревизию",
    description: "Создаёт новую неизменяемую ревизию правил для всех подписанных серверов Outpost. Требует rules:write.",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    inputSchema: { note: z.string().max(500).default("") },
  }, async ({ note }) => {
    requireScope(principal, "rules:write");
    return ok(rules.publish(note, actor));
  });

  server.registerTool("rules_discard", {
    title: "Отменить черновик",
    description: "Сбрасывает черновик к последней опубликованной ревизии. Требует rules:write.",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  }, async () => {
    requireScope(principal, "rules:write");
    return ok(rules.discard(actor));
  });

  server.registerTool("rules_rollback", {
    title: "Откатить к ревизии",
    description: "Публикует новую ревизию на основе выбранной старой версии. Требует rules:write.",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    inputSchema: { version: z.number().int().min(1) },
  }, async ({ version }) => {
    requireScope(principal, "rules:write");
    return ok(rules.rollback(version, actor));
  });

  server.registerTool("feeds_status", {
    title: "Статус серверов Outpost",
    description: "Показывает подключённые токены чтения, последнюю полученную ревизию и время синхронизации каждого сервера Outpost. Требует feeds:read.",
    annotations: { readOnlyHint: true },
  }, async () => {
    requireScope(principal, "feeds:read");
    return ok({ feeds: rules.listFeedTokens() });
  });

  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request, { parsedBody: body });
    response.headers.set("cache-control", "no-store");
    return response;
  } catch {
    return fail(500, "MCP request failed.");
  } finally {
    await server.close();
  }
}

function fail(status: number, message: string, headers?: HeadersInit) {
  return Response.json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }, {
    status,
    headers: { "cache-control": "no-store", ...headers },
  });
}
