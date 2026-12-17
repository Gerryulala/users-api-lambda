import mongoose, { type ConnectOptions } from 'mongoose';
import type { MongoConfig } from './env.js';

/**
 * Conexion cacheada a nivel de modulo: en AWS Lambda el contenedor se reutiliza
 * entre invocaciones, por lo que reutilizamos la misma conexion en lugar de
 * abrir una nueva en cada request.
 */
let connectionPromise: Promise<typeof mongoose> | null = null;

export async function connectDatabase(config: MongoConfig): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }
  if (!connectionPromise) {
    const options: ConnectOptions = {
      // DocumentDB requiere retryWrites=false; MongoDB local/Atlas tambien lo acepta.
      retryWrites: false,
      tls: config.tls,
      serverSelectionTimeoutMS: 10_000,
      maxPoolSize: 5,
      // Si la conexion no esta lista, fallar rapido en lugar de buffering indefinido.
      bufferCommands: false,
    };
    if (config.dbName !== undefined) {
      options.dbName = config.dbName;
    }

    connectionPromise = mongoose.connect(config.uri, options).catch((error: unknown) => {
      connectionPromise = null;
      throw error;
    });
  }
  return connectionPromise;
}

export async function disconnectDatabase(): Promise<void> {
  connectionPromise = null;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

/** Utilidad para tests: reinicia el estado cacheado sin conexion activa. */
export function resetDatabaseConnectionState(): void {
  connectionPromise = null;
}
