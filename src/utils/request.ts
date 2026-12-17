import type { Request } from 'express';
import type { AuthActor } from '../domain/auth.js';
import { InternalError, UnauthorizedError } from './errors.js';

export function getValidated<T>(req: Request, key: 'body' | 'query' | 'params'): T {
  const value = req.validated?.[key];
  if (value === undefined) {
    // Solo ocurre si una ruta no paso por el middleware de validacion.
    throw new InternalError('Error interno del servidor');
  }
  return value as T;
}

export function getActor(req: Request): AuthActor {
  if (!req.user) {
    throw new UnauthorizedError('Token de acceso requerido');
  }
  return req.user;
}
