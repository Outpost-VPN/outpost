import { config } from "@outpost/core/config";
import { OutpostDatabase } from "@outpost/core/db/database";
import { runCli } from "./cli";
import { HttpApplication } from "./http";
import { seedDemo } from "@outpost/core/demo";

const cliArgs = Bun.argv.slice(2);
if (cliArgs.length > 0 && cliArgs[0] !== "serve") {
  await runCli(cliArgs);
} else {
  const db = new OutpostDatabase();
  const app = new HttpApplication(db);

  app.connectionSync.recoverInterrupted();
  if (config.demo) await seedDemo(app);

  const server = Bun.serve({
    hostname: config.hostname,
    port: config.port,
    // Signed release staging may spend up to three minutes downloading from
    // GitHub before the handler returns a response. Bun caps this value at 255s.
    idleTimeout: 255,
    fetch: (request) => app.fetch(request),
  });

  console.info(`Outpost ${config.version} слушает ${server.url.origin}${config.adminPath}/`);

  const trafficTimer = setInterval(() => void app.collectTraffic(), 5_000);
  const monitoringTimer = setInterval(() => void app.collectMonitoring(), 60_000);
  const resourcesTimer = setInterval(() => void app.monitoring.resources.sample(), 5_000);
  const connectionSyncTimer = setInterval(() => void app.syncConnections(), 5_000);
  const rulesetTimer = setInterval(() => void app.refreshRulesets(), config.rulesetCheckHours * 60 * 60 * 1_000);
  const routeSubscriptionTimer = setInterval(() => void app.refreshRouteSubscription(), 5 * 60 * 1_000);
  const updateTimer = setInterval(() => void app.checkUpdates(), config.updateCheckHours * 60 * 60 * 1_000);
  void app.collectTraffic();
  void app.collectMonitoring();
  void app.syncConnections();
  if (config.production && !config.setup) {
    void app.refreshRulesets();
    void app.refreshRouteSubscription();
    void app.checkUpdates();
  }

  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.on(signal, () => {
      clearInterval(trafficTimer);
      clearInterval(monitoringTimer);
      clearInterval(resourcesTimer);
      clearInterval(connectionSyncTimer);
      clearInterval(rulesetTimer);
      clearInterval(routeSubscriptionTimer);
      clearInterval(updateTimer);
      db.close();
      server.stop(true);
      process.exit(0);
    });
  }
}
