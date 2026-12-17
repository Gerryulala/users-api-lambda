import type { ErrorRequestHandler, NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import {
  AppError,
  BadRequestError,
  ConflictError,
  ValidationError,
} from '../utils/errors.js';
import type { Logger } from '../utils/logger.js';

function isBodyParserJsonError(error: unknown): boolean {
  return (
    error instanceof SyntaxError &&
    'status' in error &&
    (error as { status?: unknown }).status === 400
  );
}

interface ErrorPayload {
  error: {
    code: string;
    message: string;
    details?: { field: string; message: string }[];
  };
}

/**
 * Manejo centralizado de errores: traduce excepciones a respuestas HTTP
 * consistentes sin stack traces ni datos sensibles.
 */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, req: Request, res: Response, _next: NextFunction): void => {
    if (res.headersSent) {
      // La respuesta ya inicio; no hay forma segura de reescribirla.
      return;
    }

    let appError: AppError;

    if (error instanceof AppError) {
      appError = error;
    } else if (error instanceof ZodError) {
      appError = new ValidationError(
        error.issues.map((issue) => ({
          field: issue.path.map(String).join('.') || 'body',
          message: issue.message,
        })),
      );
    } else if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 11000
    ) {
      appError = new ConflictError('Ya existe un usuario con ese email');
    } else if (error instanceof mongoose.Error.CastError) {
      appError = new BadRequestError('Identificador invalido');
    } else if (isBodyParserJsonError(error)) {
      appError = new BadRequestError('JSON invalido en el cuerpo de la solicitud');
    } else {
      appError = new AppError(500, 'INTERNAL_ERROR', 'Error interno del servidor');
    }

    const logFields = {
      requestId: req.requestId,
      method: req.method,
      path: req.path,
      statusCode: appError.statusCode,
      errorCode: appError.code,
    };

    if (appError.statusCode >= 500) {
      // No se registra mensaje ni stack del error original para evitar filtrar datos.
      logger.error('unhandled_error', {
        ...logFields,
        errorName: error instanceof Error ? error.name : 'UnknownError',
      });
    } else {
      logger.warn('request_error', logFields);
    }

    const payload: ErrorPayload = {
      error: {
        code: appError.code,
        message: appError.message,
      },
    };
    if (appError.details !== undefined) {
      payload.error.details = appError.details;
    }

    res.status(appError.statusCode).json(payload);
  };
}
