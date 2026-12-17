import { z } from 'zod';
import { parseEncryptionKey, type Keyring } from '../utils/crypto.js';
import type { LogLevel } from '../utils/logger.js';

export interface MongoConfig {
  uri: string;
  dbName?: string;
  tls: boolean;
}

export interface JwtConfig {
  secret: string;
  expiresIn: string;
  issuer: string;
  audience: string;
}

export interface AppConfig {
  nodeEnv: string;
  port: number;
  logLevel: LogLevel;
  mongo: MongoConfig;
  jwt: JwtConfig;
  keyring: Keyring;
  blindIndexKey: Buffer;
  bcryptRounds: number;
}

const envSchema = z.object({
  NODE_ENV: z.string().min(1).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
  MONGODB_URI: z.string().trim().min(1, 'MONGODB_URI es requerida'),
  MONGODB_DB_NAME: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === undefined || value === '' ? undefined : value)),
  MONGODB_TLS: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET debe tener al menos 32 caracteres'),
  JWT_EXPIRES_IN: z.string().min(2).default('1h'),
  JWT_ISSUER: z.string().min(1).default('users-api'),
  JWT_AUDIENCE: z.string().min(1).default('users-api-clients'),
  ENCRYPTION_KEY: z.string().min(1, 'ENCRYPTION_KEY es requerida'),
  ENCRYPTION_KEY_VERSION: z.coerce.number().int().min(1).default(1),
  ENCRYPTION_PREVIOUS_KEYS: z.string().optional(),
  BLIND_INDEX_KEY: z.string().min(1, 'BLIND_INDEX_KEY es requerida'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),
});

function buildKeyring(
  currentKeyRaw: string,
  currentVersion: number,
  previousKeysRaw: string | undefined,
): Keyring {
  const keys = new Map<number, Buffer>();

  if (previousKeysRaw && previousKeysRaw.trim() !== '') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(previousKeysRaw);
    } catch {
      throw new Error('ENCRYPTION_PREVIOUS_KEYS debe ser un JSON valido con formato {"version":"llave"}');
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('ENCRYPTION_PREVIOUS_KEYS debe ser un objeto JSON {"version":"llave"}');
    }
    for (const [versionRaw, keyRaw] of Object.entries(parsed as Record<string, unknown>)) {
      const version = Number(versionRaw);
      if (!Number.isInteger(version) || version < 1) {
        throw new Error(`Version de llave invalida en ENCRYPTION_PREVIOUS_KEYS: ${versionRaw}`);
      }
      if (typeof keyRaw !== 'string') {
        throw new Error(`La llave de la version ${version} debe ser una cadena`);
      }
      keys.set(version, parseEncryptionKey(keyRaw));
    }
  }

  keys.set(currentVersion, parseEncryptionKey(currentKeyRaw));
  return { currentVersion, keys };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'ENV'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuracion invalida: ${problems}`);
  }
  const data = parsed.data;

  const keyring = buildKeyring(
    data.ENCRYPTION_KEY,
    data.ENCRYPTION_KEY_VERSION,
    data.ENCRYPTION_PREVIOUS_KEYS,
  );
  const blindIndexKey = parseEncryptionKey(data.BLIND_INDEX_KEY);

  const mongo: MongoConfig = {
    uri: data.MONGODB_URI,
    tls: data.MONGODB_TLS,
  };
  if (data.MONGODB_DB_NAME !== undefined) {
    mongo.dbName = data.MONGODB_DB_NAME;
  }

  return {
    nodeEnv: data.NODE_ENV,
    port: data.PORT,
    logLevel: data.LOG_LEVEL,
    mongo,
    jwt: {
      secret: data.JWT_SECRET,
      expiresIn: data.JWT_EXPIRES_IN,
      issuer: data.JWT_ISSUER,
      audience: data.JWT_AUDIENCE,
    },
    keyring,
    blindIndexKey,
    bcryptRounds: data.BCRYPT_ROUNDS,
  };
}
