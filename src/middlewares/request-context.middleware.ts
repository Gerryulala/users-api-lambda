import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import type { Logger } from '../utils/logger.js';

const CORRELATION_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * Asigna un correlation id por request (respeta x-correlation-id valido)
 * y registra un log estructurado al finalizar la respuesta.
 */
export function requestContext(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const incoming = req.headers['x-correlation-id'];
    const correlationId =
      typeof incoming === 'string' && CORRELATION_ID_PATTERN.test(incoming)
        ? incoming
        : randomUUID();

    req.requestId = correlationId;
    res.setHeader('x-correlation-id', correlationId);

    const startedAt = Date.now();
    res.on('finish', () => {
      logger.info('http_request', {
        requestId: correlationId,
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        durationMs: Date.now() - startedAt,
      });
    });

    next();
  };
}
