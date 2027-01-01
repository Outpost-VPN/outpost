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

  const activeBackground = new Set<Promise<unknown>>();
  let shuttingDown = false;
  const runBackground = (task: () => Promise<unknown>) => {
    if (shuttingDown) return;
    const promise = task()
      .catch(() => undefined)
      .finally(() => {
        activeBackground.delete(promise);
      });
    activeBackground.add(promise);
  };
  const trafficTimer = setInterval(() => runBackground(() => app.collectTraffic()), 5_000);
  const monitoringTimer = setInterval(() => runBackground(async () => {
    app.operations.reconcileUpdates();
    await app.collectMonitoring();
  }), 60_000);
  const resourcesTimer = setInterval(() => runBackground(() => app.monitoring.resources.sample()), 5_000);
  const connectionSyncTimer = setInterval(() => runBackground(() => app.syncConnections()), 5_000);
  const rulesetTimer = config.setup
    ? undefined
    : setInterval(() => runBackground(() => app.refreshRulesets()), config.rulesetCheckHours * 60 * 60 * 1_000);
  const routeSubscriptionTimer = config.setup
    ? undefined
    : setInterval(() => runBackground(() => app.refreshRouteSubscription()), 5 * 60 * 1_000);
  const updateTimer = config.setup
    ? undefined
    : setInterval(() => runBackground(() => app.checkUpdates()), config.updateCheckHours * 60 * 60 * 1_000);
  runBackground(() => app.collectTraffic());
  runBackground(() => app.collectMonitoring());
  runBackground(() => app.syncConnections());
  if (config.production && !config.setup) {
    runBackground(() =>
      app.refreshRulesets()
        .catch(() => undefined)
        .finally(() => {
          if (!shuttingDown) return app.refreshRouteSubscription();
        }),
    );
    runBackground(() => app.checkUpdates());
  }

  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.on(signal, () => {
      if (shuttingDown) return;
      shuttingDown = true;
      clearInterval(trafficTimer);
      clearInterval(monitoringTimer);
      clearInterval(resourcesTimer);
      clearInterval(connectionSyncTimer);
      if (rulesetTimer) clearInterval(rulesetTimer);
      if (routeSubscriptionTimer) clearInterval(routeSubscriptionTimer);
      if (updateTimer) clearInterval(updateTimer);
      server.stop(true);
      const pending = [...activeBackground];
      const timeout = new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 3_000);
        timer.unref?.();
      });
      void Promise.race([Promise.allSettled(pending), timeout]).finally(() => {
        try {
          db.close();
        } finally {
          process.exit(0);
        }
      });
    });
  }
}
