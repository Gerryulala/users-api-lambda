import express, { type Express } from 'express';
import type { AuthService } from './services/auth.service.js';
import type { UserService } from './services/user.service.js';
import { createErrorHandler } from './middlewares/error.middleware.js';
import { requestContext } from './middlewares/request-context.middleware.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createUserRouter } from './routes/user.routes.js';
import { NotFoundError } from './utils/errors.js';
import { silentLogger, type Logger } from './utils/logger.js';

export interface AppDependencies {
  userService: UserService;
  authService: AuthService;
  logger?: Logger;
}

export function createApp(deps: AppDependencies): Express {
  const logger = deps.logger ?? silentLogger;
  const app = express();

  app.disable('x-powered-by');
  app.use(requestContext(logger));
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.use('/auth', createAuthRouter(deps.authService));
  app.use('/users', createUserRouter(deps.userService, deps.authService));

  app.use((_req, _res, next) => {
    next(new NotFoundError('Ruta no encontrada'));
  });

  app.use(createErrorHandler(logger));

  return app;
}
