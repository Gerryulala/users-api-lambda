import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AuthActor } from '../domain/auth.js';
import type { UserRole } from '../domain/user.js';
import type { AuthService } from '../services/auth.service.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export function createAuthenticate(authService: AuthService): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
      next(new UnauthorizedError('Token de acceso requerido'));
      return;
    }
    const token = header.slice('Bearer '.length).trim();
    if (token === '') {
      next(new UnauthorizedError('Token de acceso requerido'));
      return;
    }
    try {
      req.user = authService.verifyAccessToken(token);
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireRole(...roles: UserRole[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const actor: AuthActor | undefined = req.user;
    if (!actor) {
      next(new UnauthorizedError('Token de acceso requerido'));
      return;
    }
    if (!roles.includes(actor.rol)) {
      next(new ForbiddenError('No tiene permisos para realizar esta accion'));
      return;
    }
    next();
  };
}
