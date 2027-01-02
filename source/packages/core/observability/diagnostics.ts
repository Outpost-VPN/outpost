import {parseDiagnosticRequest, diagnosticReportSchema, type DiagnosticRequest, type DiagnosticProfile, type DiagnosticReport, type DiagnosticStage} from "@outpost/shared/diagnostics";
import {runProbes, icmpMeasurement} from "@outpost/diagnostics/probes";
import type {OutpostDatabase} from "../db/database";
import {callAgent} from "../agent-client";
import {OperationService} from "../maintenance/operations";
import {ConnectionService} from "../connections/connections";
import { ServiceError } from "../errors";
import {ResourceService, summarizeResources, type ResourceSample} from "./resources";
import {config} from "../config";
import {clientEndpoint, hysteriaClientConfig, mihomoOutbound, singBoxOutbound} from "../subscriptions/method-outbounds";
import {createToken, hashToken, tokensEqual} from "../security";

type ClientJob = {actor: string; request: DiagnosticRequest; claimed: boolean; expiresAt: number; claimTimer?: ReturnType<typeof setTimeout>; tokenHash?: string;
  resolve?: (report: DiagnosticReport) => void; progress?: () => void; report?: DiagnosticReport; complete?: boolean};

const byteLimitOvershoot = 256 * 1024;

export class DiagnosticService {
  private clients = new Map<string, ClientJob>();
  constructor(private db: OutpostDatabase, private operations: OperationService, private resources: ResourceService,
    private connections: ConnectionService, private probe = runProbes, private agent = callAgent) {}

  run(input: unknown, actor: string) {
    if (this.db.raw.query<{count: number}, []>("SELECT COUNT(*) AS count FROM operations WHERE kind='diagnostic' AND status IN ('queued','running')").get()!.count >= 1)
      throw new ServiceError(409, "A diagnostic is already running; read or cancel it first", undefined, "diagnostic.already_running");
    let request = parseDiagnosticRequest(input);
    for (const value of [request.target, request.uploadTarget]) {
      const url = new URL(value);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.hash) throw new ServiceError(400, "Only HTTP(S) targets without credentials or fragment are supported", undefined, "diagnostic.invalid_target");
    }
    if (request.connectionId) {
      const connection = this.connections.get(request.connectionId);
      if (connection.status !== "active" || connection.suspended_at) throw new ServiceError(409, "The diagnostic connection must be active", undefined, "diagnostic.connection_inactive");
    }
    if (request.kind === "compare" || request.kind === "transport-speed" || request.methodIds.length) {
      const methods = this.db.methods.list().filter(method => method.enabled && this.db.engines.has(method.engine));
      if (request.kind === "transport-speed" && !request.methodIds.length) request.methodIds = methods.filter(method => method.engine === "hysteria" && method.protocol === "hysteria2").map(method => method.id);
      else if (request.kind === "compare" && !request.methodIds.length) request.methodIds = methods.map(method => method.id).slice(0, 8);
      if (!request.methodIds.length || request.methodIds.some(id => !methods.some(method => method.id === id && (request.kind !== "transport-speed" || method.engine === "hysteria" && method.protocol === "hysteria2"))))
        throw new ServiceError(400, "Select enabled, installed methods compatible with this diagnostic", undefined, "diagnostic.incompatible_methods");
      if (new Set(request.methodIds).size !== request.methodIds.length) throw new ServiceError(400, "Duplicate diagnostic methods", undefined, "diagnostic.duplicate_methods");
      request = parseDiagnosticRequest(request);
    }
    let id = "";
    const operation = this.operations.runDiagnostic(request, actor, (signal, report) => this.execute(id, request, signal, report));
    id = operation.id;
    if (request.vantage === "client") {
      const expiresAt = Date.now() + 300_000;
      const claimTimer = setTimeout(() => {
        const current = this.clients.get(id);
        if (current && !current.claimed) {
          this.clients.delete(id);
          try { this.operations.cancelDiagnostic(id, current.actor); } catch {}
        }
      }, 300_000);
      claimTimer.unref?.();
      this.clients.set(id, {actor, request, claimed: false, expiresAt, claimTimer});
    }
    return {...operation, ...(request.vantage === "client" ? {runner: {command: `outpostctl diagnose --operation ${id} --interface <physical-interface>`, claimExpiresAt: this.clients.get(id)!.expiresAt}} : {})};
  }

  get(id: string, includeSamples = false) {
    const operation = this.operations.get(id, includeSamples);
    if (operation.kind !== "diagnostic") throw new ServiceError(404, "Diagnostic not found", undefined, "diagnostic.not_found");
    return operation;
  }

  cancel(id: string, actor: string) {
    this.get(id);
    const result = this.operations.cancelDiagnostic(id, actor);
    const job = this.clients.get(id);
    if (job?.claimTimer) { clearTimeout(job.claimTimer); job.claimTimer = undefined; }
    this.clients.delete(id);
    return result;
  }

  claim(id: string, actor: string) {
    const job = this.clients.get(id);
    if (!job || job.actor !== actor || job.claimed || job.expiresAt < Date.now() || this.get(id).status !== "running") throw new ServiceError(409, "Client diagnostic is not claimable", undefined, "diagnostic.not_claimable");
    const profiles = this.profiles(job.request);
    const token = createToken();
    job.claimed = true;
    if (job.claimTimer) { clearTimeout(job.claimTimer); job.claimTimer = undefined; }
    job.tokenHash = hashToken(token);
    job.expiresAt += 300_000;
    return {request: job.request, profiles, reportToken: token, expiresAt: job.expiresAt};
  }

  report(id: string, actor: string, token: string, value: unknown, complete = true) {
    const job = this.clients.get(id);
    if (!job || job.actor !== actor || job.expiresAt < Date.now() || !job.tokenHash || !tokensEqual(token, job.tokenHash) || this.get(id).status !== "running") throw new ServiceError(409, "Client diagnostic report rejected", undefined, "diagnostic.report_rejected");
    const report = diagnosticReportSchema.parse(value);
    if (report.runner.finishedAt < report.runner.startedAt || report.runner.finishedAt - report.runner.startedAt > 300_000) throw new ServiceError(400, "Invalid runner interval", undefined, "diagnostic.invalid_interval");
    if (report.stages.some(stage => stage.methodId && !job.request.methodIds.includes(stage.methodId) && !(stage.methodId === "direct" && (job.request.kind === "compare" || !job.request.methodIds.length)))) throw new ServiceError(400, "Unexpected diagnostic method", undefined, "diagnostic.unexpected_method");
    const expected = [...job.request.methodIds, ...(job.request.kind === "compare" || !job.request.methodIds.length ? ["direct"] : [])];
    if (complete && expected.some(id => !report.stages.some(stage => stage.methodId === id))) throw new ServiceError(400, "Incomplete diagnostic report", undefined, "diagnostic.incomplete_report");
    if (report.stages.some(stage => {
      const limit = stage.code === "byte_limit" ? job.request.byteLimit + byteLimitOvershoot : job.request.byteLimit;
      return ["bytes", "downloadBytes", "uploadBytes"].some(key => typeof stage.metrics[key] === "number" && (stage.metrics[key] as number) > limit);
    })) throw new ServiceError(400, "Transfer exceeded the diagnostic byte limit", undefined, "diagnostic.byte_limit_exceeded");
    job.report = report; job.complete = complete; job.progress?.();
    if (complete) {job.resolve?.(report); job.tokenHash = undefined;}
    return {accepted: true};
  }

  private async execute(id: string, request: DiagnosticRequest, cancelled: AbortSignal, report: (result: unknown, progress?: number) => void) {
    const startedAt = Date.now(), samples: ResourceSample[] = [], stages: DiagnosticStage[] = [];
    const signal = AbortSignal.any([cancelled, AbortSignal.timeout(request.vantage === "client" ? 600_000 : 240_000)]);
    let sampling = false, done = false;
    const sample = async () => {
      if (sampling || done || samples.length >= 120) return;
      sampling = true;
      try {await this.resources.sample(); const snapshot = this.resources.current().snapshot; if (snapshot) samples.push(snapshot);} finally {sampling = false;}
    };
    const state = () => ({request, startedAt, sampledAt: Date.now(), stages: this.clients.get(id)?.report?.stages ?? [...stages], resources: [...samples], resourceSummary: summarizeResources(samples),
      measurementPath: request.vantage === "server" ? "server-to-origin" : request.kind === "transport-speed" ? "client-to-vpn-server" : request.methodIds.length ? "client-via-vpn-to-origin" : "client-to-origin",
      observedFrom: request.vantage, quicLossPercent: null, ...(request.vantage === "client" ? {clientEvidence: "reported-by-authorized-runner"} : {})});
    const emitProgress = () => { if (!done) report(state()); };
    const client = this.clients.get(id);
    if (client) client.progress = emitProgress;
    await sample();
    const timer = setInterval(() => {
      if (done || (request.vantage === "client" && !this.clients.get(id)?.claimed)) return;
      void sample().then(() => emitProgress()).catch(() => {});
    }, 3_000);
    try {
      if (request.vantage === "server") await this.probe(request, signal, async stage => {stages.push(stage); await sample(); emitProgress();}, {
        icmp: async (address, count, signal) => {
          const reply = await this.agent({action: "network.ping", payload: {address, count}}, config.agentSocket, signal);
          return icmpMeasurement(JSON.parse(String(reply.output)));
        },
      });
      else {
        signal.throwIfAborted();
        const job = this.clients.get(id);
        if (!job) throw new Error("Diagnostic cancelled or expired");
        job.progress = emitProgress;
        const result = await new Promise<DiagnosticReport>((resolve, reject) => {
          const aborted = () => {job.resolve = undefined; reject(new Error("Diagnostic cancelled or expired"));};
          job.resolve = result => {signal.removeEventListener("abort", aborted); resolve(result);};
          signal.addEventListener("abort", aborted, {once: true});
          if (signal.aborted) aborted();
          else if (job.report && job.complete) job.resolve(job.report);
        });
        stages.push(...result.stages);
        await sample();
        return {...state(), runner: result.runner, finishedAt: Math.max(startedAt, Date.now()), successful: stages.length > 0 && stages.every(stage => stage.ok)};
      }
      return {...state(), finishedAt: Math.max(startedAt, Date.now()), successful: stages.length > 0 && stages.every(stage => stage.ok)};
    } finally {
      done = true;
      clearInterval(timer);
      const job = this.clients.get(id);
      if (job?.claimTimer) { clearTimeout(job.claimTimer); job.claimTimer = undefined; }
      this.clients.delete(id);
    }
  }

  private profiles(request: DiagnosticRequest): DiagnosticProfile[] {
    if (!request.methodIds.length) return [];
    const connection = this.connections.get(request.connectionId!);
    if (connection.status !== "active" || connection.suspended_at) throw new ServiceError(409, "Connection is no longer active", undefined, "diagnostic.connection_no_longer_active");
    const host = request.family === "ipv6" ? config.domain : config.publicIp || config.domain;
    const context = clientEndpoint({connection, credentials: this.connections.credentials(connection.id)}, host);
    return request.methodIds.map(id => {
      const method = this.db.methods.list().find(method => method.id === id && method.enabled && this.db.engines.has(method.engine));
      if (!method) throw new ServiceError(409, "Diagnostic method changed; start a new test", undefined, "diagnostic.method_changed");
      if (request.kind === "transport-speed") {
        const hy2 = hysteriaClientConfig(method);
        return {methodId: id, protocol: method.protocol, family: "hysteria", config: {
          server: `${host.includes(":") ? `[${host}]` : host}:${method.settings.port}`, auth: context.credentials.hysteria.password,
          ...(hy2.obfs && hy2.obfsPassword
            ? {obfs: {type: hy2.obfs, [hy2.obfs]: {password: hy2.obfsPassword, ...(hy2.minPacketSize !== undefined && hy2.maxPacketSize !== undefined ? {minPacketSize: hy2.minPacketSize, maxPacketSize: hy2.maxPacketSize} : {})}}}
            : {}),
          tls: {sni: config.domain, insecure: false}}};
      }
      const family = method.protocol === "naive" ? "sing-box" : "mihomo";
      const outbound = family === "sing-box" ? singBoxOutbound(method, context) : mihomoOutbound(method, context);
      return {methodId: id, protocol: method.protocol, family, config: outbound};
    });
  }
}
