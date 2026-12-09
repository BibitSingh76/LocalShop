import mongoose, { type ConnectOptions } from 'mongoose';
import { env } from './env.js';

export type DatabaseConnectionStatus =
  | 'disconnected'
  | 'connected'
  | 'connecting'
  | 'disconnecting';

export interface DatabaseHealth {
  status: DatabaseConnectionStatus;
  connected: boolean;
}

const MONGO_CONNECTION_OPTIONS: ConnectOptions = {
  serverSelectionTimeoutMS: 5000,
  socketTimeoutMS: 45000,
  maxPoolSize: 10,
  autoIndex: env.nodeEnv !== 'production',
};

let activeConnectionPromise: Promise<typeof mongoose | null> | null = null;
let listenersRegistered = false;

/**
 * Redacts embedded credentials from any MongoDB URI that may appear in error messages.
 */
export function sanitizeDatabaseErrorMessage(message: string): string {
  return message.replace(/mongodb(\+srv)?:\/\/[^@\s]+@/gi, 'mongodb$1://***@');
}

function registerConnectionListeners(): void {
  if (listenersRegistered) {
    return;
  }

  mongoose.connection.on('connected', () => {
    console.info('[database] MongoDB connection established.');
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('[database] MongoDB connection disconnected.');
  });

  mongoose.connection.on('error', (error: unknown) => {
    const rawMessage = error instanceof Error ? error.message : 'Unknown MongoDB connection error.';
    console.error('[database] MongoDB connection error:', sanitizeDatabaseErrorMessage(rawMessage));
  });

  listenersRegistered = true;
}

/**
 * Returns live database connectivity derived directly from Mongoose readyState.
 */
export function getDatabaseStatus(): DatabaseHealth {
  switch (mongoose.connection.readyState) {
    case 1:
      return { status: 'connected', connected: true };
    case 2:
      return { status: 'connecting', connected: false };
    case 3:
      return { status: 'disconnecting', connected: false };
    case 0:
    default:
      return { status: 'disconnected', connected: false };
  }
}

/**
 * Establishes a Mongoose connection when MONGODB_URI is configured,
 * reusing any in-flight connection attempt to prevent duplicate connections.
 */
export async function connectDatabase(): Promise<typeof mongoose | null> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  if (activeConnectionPromise) {
    return activeConnectionPromise;
  }

  const uri = env.mongodbUri;
  if (!uri) {
    if (env.nodeEnv === 'production') {
      throw new Error('Database connection failed: MONGODB_URI is required in production.');
    }

    console.warn(
      '[database] MONGODB_URI is not configured; starting server with database status "disconnected".',
    );
    return null;
  }

  registerConnectionListeners();

  activeConnectionPromise = mongoose
    .connect(uri, MONGO_CONNECTION_OPTIONS)
    .catch((error: unknown) => {
      const rawMessage = error instanceof Error ? error.message : 'Unknown connection error.';
      const errorName = error instanceof Error ? error.name : 'DatabaseConnectionError';
      const safeMessage = sanitizeDatabaseErrorMessage(rawMessage);
      throw new Error(`MongoDB connection failed (${errorName}): ${safeMessage}`);
    })
    .finally(() => {
      activeConnectionPromise = null;
    });

  return activeConnectionPromise;
}

/**
 * Gracefully closes the active Mongoose connection during shutdown.
 */
export async function disconnectDatabase(): Promise<void> {
  if (activeConnectionPromise) {
    try {
      await activeConnectionPromise;
    } catch {
      // Initial connection already failed; proceed cleanly with shutdown.
    }
  }

  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
