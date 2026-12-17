import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodType } from 'zod';
import { ValidationError, type ValidationDetail } from '../utils/errors.js';

export interface ValidationSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

function toDetails(issues: { path: PropertyKey[]; message: string }[]): ValidationDetail[] {
  return issues.map((issue) => ({
    field: issue.path.map(String).join('.') || 'body',
    message: issue.message,
  }));
}

export function validate(schemas: ValidationSchemas): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      const validated: NonNullable<Request['validated']> = {};

      if (schemas.params) {
        const result = schemas.params.safeParse(req.params);
        if (!result.success) {
          throw new ValidationError(toDetails(result.error.issues), 'Parametros invalidos');
        }
        validated.params = result.data;
      }

      if (schemas.query) {
        const result = schemas.query.safeParse(req.query);
        if (!result.success) {
          throw new ValidationError(toDetails(result.error.issues), 'Parametros de consulta invalidos');
        }
        validated.query = result.data;
      }

      if (schemas.body) {
        const result = schemas.body.safeParse(req.body);
        if (!result.success) {
          throw new ValidationError(toDetails(result.error.issues), 'Datos de entrada invalidos');
        }
        validated.body = result.data;
      }

      req.validated = validated;
      next();
    } catch (error) {
      next(error);
    }
  };
}
