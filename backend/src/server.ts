import type { Server } from 'node:http';
import { app } from './app.js';
import {
  connectDatabase,
  disconnectDatabase,
  getDatabaseStatus,
  sanitizeDatabaseErrorMessage,
} from './config/database.js';
import { env } from './config/env.js';

let server: Server | null = null;
let isShuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  console.info(`Received ${signal}. Shutting down LocalShop backend...`);

  try {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server?.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
    }

    await disconnectDatabase();
    process.exit(0);
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : 'Unknown shutdown error.';
    console.error('Error during graceful shutdown:', sanitizeDatabaseErrorMessage(rawMessage));
    process.exit(1);
  }
}

async function startServer(): Promise<void> {
  await connectDatabase();

  server = app.listen(env.port, () => {
    const dbStatus = getDatabaseStatus();
    console.info(
      `LocalShop backend listening on port ${env.port} (${env.nodeEnv}) at ${env.apiPrefix} [database: ${dbStatus.status}]`,
    );
  });
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

startServer().catch((error: unknown) => {
  const rawMessage = error instanceof Error ? error.message : 'Unknown startup error.';
  console.error('[startup] Failed to start LocalShop backend:', sanitizeDatabaseErrorMessage(rawMessage));
  process.exit(1);
});
