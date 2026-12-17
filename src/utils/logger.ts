export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

export interface Logger {
  debug(message: string, fields?: Record<string, unknown>): void;
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

/**
 * Logger estructurado en JSON (una linea por evento) con soporte de
 * correlation id a traves de los campos que envia cada capa.
 */
export function createLogger(level: LogLevel = 'info'): Logger {
  const threshold = LEVEL_PRIORITY[level];

  const write = (logLevel: Exclude<LogLevel, 'silent'>, message: string, fields?: Record<string, unknown>) => {
    if (LEVEL_PRIORITY[logLevel] < threshold) {
      return;
    }
    // Nunca escribir en consola datos sensibles: los llamadores solo pasan
    // metadatos (requestId, metodo, ruta, statusCode, duracion, codigos).
    const entry = {
      timestamp: new Date().toISOString(),
      level: logLevel,
      message,
      ...fields,
    };
    const line = JSON.stringify(entry);
    if (logLevel === 'error') {
      console.error(line);
    } else if (logLevel === 'warn') {
      console.warn(line);
    } else {
      console.log(line);
    }
  };

  return {
    debug: (message, fields) => write('debug', message, fields),
    info: (message, fields) => write('info', message, fields),
    warn: (message, fields) => write('warn', message, fields),
    error: (message, fields) => write('error', message, fields),
  };
}

export const silentLogger: Logger = createLogger('silent');
