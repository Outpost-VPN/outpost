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

  const runBackground = (task: () => Promise<unknown>) => {
    void task().catch(() => undefined);
  };
  const trafficTimer = setInterval(() => runBackground(() => app.collectTraffic()), 5_000);
  const monitoringTimer = setInterval(() => runBackground(() => app.collectMonitoring()), 60_000);
  const resourcesTimer = setInterval(() => runBackground(() => app.monitoring.resources.sample()), 5_000);
  const connectionSyncTimer = setInterval(() => runBackground(() => app.syncConnections()), 5_000);
  const rulesetTimer = setInterval(() => runBackground(() => app.refreshRulesets()), config.rulesetCheckHours * 60 * 60 * 1_000);
  const routeSubscriptionTimer = setInterval(() => runBackground(() => app.refreshRouteSubscription()), 5 * 60 * 1_000);
  const updateTimer = setInterval(() => runBackground(() => app.checkUpdates()), config.updateCheckHours * 60 * 60 * 1_000);
  runBackground(() => app.collectTraffic());
  runBackground(() => app.collectMonitoring());
  runBackground(() => app.syncConnections());
  if (config.production && !config.setup) {
    void app.refreshRulesets()
      .catch(() => undefined)
      .finally(() => runBackground(() => app.refreshRouteSubscription()));
    runBackground(() => app.checkUpdates());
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
      server.stop(true);
      db.close();
      process.exit(0);
    });
  }
}
