import { Router } from 'express';
import { UserController } from '../controllers/user.controller.js';
import { createAuthenticate, requireRole } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import type { AuthService } from '../services/auth.service.js';
import type { UserService } from '../services/user.service.js';
import {
  createUserSchema,
  listUsersQuerySchema,
  updateUserSchema,
  userIdParamsSchema,
} from '../validators/user.validator.js';

export function createUserRouter(userService: UserService, authService: AuthService): Router {
  const router = Router();
  const controller = new UserController(userService);
  const authenticate = createAuthenticate(authService);
  const adminOnly = requireRole('ADMIN');

  router.use(authenticate);

  router.post(
    '/',
    adminOnly,
    validate({ body: createUserSchema }),
    controller.create,
  );

  router.get(
    '/',
    adminOnly,
    validate({ query: listUsersQuerySchema }),
    controller.list,
  );

  router.get(
    '/:id',
    validate({ params: userIdParamsSchema }),
    controller.getById,
  );

  router.patch(
    '/:id',
    validate({ params: userIdParamsSchema, body: updateUserSchema }),
    controller.update,
  );

  router.delete(
    '/:id',
    adminOnly,
    validate({ params: userIdParamsSchema }),
    controller.delete,
  );

  return router;
}
