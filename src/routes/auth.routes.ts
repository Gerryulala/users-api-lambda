import { Router } from 'express';
import { AuthController } from '../controllers/auth.controller.js';
import { validate } from '../middlewares/validate.middleware.js';
import type { AuthService } from '../services/auth.service.js';
import { loginSchema } from '../validators/auth.validator.js';

export function createAuthRouter(authService: AuthService): Router {
  const router = Router();
  const controller = new AuthController(authService);

  router.post('/login', validate({ body: loginSchema }), controller.login);

  return router;
}
