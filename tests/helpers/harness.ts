import type { Express } from 'express';
import { createApp } from '../../src/app.js';
import type { AppConfig } from '../../src/config/env.js';
import { AuthService } from '../../src/services/auth.service.js';
import { UserService } from '../../src/services/user.service.js';
import { CryptoService, parseEncryptionKey } from '../../src/utils/crypto.js';
import { silentLogger, type Logger } from '../../src/utils/logger.js';
import { BcryptPasswordHasher } from '../../src/utils/password.js';
import { InMemoryUserRepository } from './in-memory-user.repository.js';

export const TEST_ENCRYPTION_KEY_V1 =
  '1111111111111111111111111111111111111111111111111111111111111111';
export const TEST_ENCRYPTION_KEY_V2 =
  '2222222222222222222222222222222222222222222222222222222222222222';
export const TEST_BLIND_INDEX_KEY =
  '3333333333333333333333333333333333333333333333333333333333333333';

export function buildTestConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const key1 = parseEncryptionKey(TEST_ENCRYPTION_KEY_V1);
  const base: AppConfig = {
    nodeEnv: 'test',
    port: 0,
    logLevel: 'silent',
    mongo: { uri: 'mongodb://127.0.0.1:27017/test', tls: false },
    jwt: {
      secret: 'test-secret-key-with-at-least-32-characters!!',
      expiresIn: '1h',
      issuer: 'users-api',
      audience: 'users-api-clients',
    },
    keyring: { currentVersion: 1, keys: new Map([[1, key1]]) },
    blindIndexKey: parseEncryptionKey(TEST_BLIND_INDEX_KEY),
    bcryptRounds: 4,
  };
  return { ...base, ...overrides };
}

export interface TestHarness {
  config: AppConfig;
  repository: InMemoryUserRepository;
  crypto: CryptoService;
  userService: UserService;
  authService: AuthService;
  app: Express;
}

export function createTestHarness(options: { logger?: Logger } = {}): TestHarness {
  const config = buildTestConfig();
  const repository = new InMemoryUserRepository();
  const crypto = new CryptoService(config.keyring, config.blindIndexKey);
  const passwordHasher = new BcryptPasswordHasher(config.bcryptRounds);

  const userService = new UserService({ userRepository: repository, crypto, passwordHasher });
  const authService = new AuthService({
    userRepository: repository,
    crypto,
    passwordHasher,
    jwt: config.jwt,
  });
  const app = createApp({
    userService,
    authService,
    logger: options.logger ?? silentLogger,
  });

  return { config, repository, crypto, userService, authService, app };
}
