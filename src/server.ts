import 'dotenv/config';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { loadConfig } from './config/env.js';
import { createContainer } from './container.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const container = createContainer(config);

  await connectDatabase(config.mongo);

  const app = createApp({
    userService: container.userService,
    authService: container.authService,
    logger: container.logger,
  });

  const server = app.listen(config.port, () => {
    container.logger.info('server_started', {
      port: config.port,
      nodeEnv: config.nodeEnv,
    });
  });

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    container.logger.info('server_shutdown', { signal });
    server.close(() => {
      disconnectDatabase()
        .catch(() => undefined)
        .finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      message: 'startup_failed',
      errorName: error instanceof Error ? error.name : 'UnknownError',
    }),
  );
  process.exit(1);
});
