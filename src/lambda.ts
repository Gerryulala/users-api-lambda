import 'dotenv/config';
import serverless from 'serverless-http';
import { createApp } from './app.js';
import { connectDatabase } from './config/db.js';
import { loadConfig } from './config/env.js';
import { createContainer } from './container.js';

type ServerlessHandler = ReturnType<typeof serverless>;

/**
 * En AWS Lambda el handler se inicializa una sola vez por contenedor
 * (cold start) y se reutiliza en invocaciones calientes, al igual que la
 * conexion a MongoDB cacheada en config/db.ts.
 */
let bootstrapPromise: Promise<ServerlessHandler> | null = null;

async function bootstrap(): Promise<ServerlessHandler> {
  const config = loadConfig();
  await connectDatabase(config.mongo);
  const container = createContainer(config);
  const app = createApp({
    userService: container.userService,
    authService: container.authService,
    logger: container.logger,
  });
  return serverless(app);
}

export const handler = async (
  event: object,
  context: { callbackWaitsForEmptyEventLoop?: boolean },
): Promise<object> => {
  // Permite que Lambda congele el contenedor sin esperar el event loop de Mongo.
  context.callbackWaitsForEmptyEventLoop = false;

  if (!bootstrapPromise) {
    bootstrapPromise = bootstrap().catch((error: unknown) => {
      bootstrapPromise = null;
      throw error;
    });
  }

  try {
    const serverlessHandler = await bootstrapPromise;
    return await serverlessHandler(event, context);
  } catch (error: unknown) {
    // Respuesta generica: no se expone stack ni detalle interno.
    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'error',
        message: 'lambda_bootstrap_error',
        errorName: error instanceof Error ? error.name : 'UnknownError',
      }),
    );
    return {
      statusCode: 500,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Error interno del servidor',
        },
      }),
    };
  }
};
