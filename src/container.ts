import type { AppConfig } from './config/env.js';
import { MongooseUserRepository, type UserRepository } from './repositories/user.repository.js';
import { AuthService } from './services/auth.service.js';
import { UserService } from './services/user.service.js';
import { CryptoService } from './utils/crypto.js';
import { createLogger, type Logger } from './utils/logger.js';
import { BcryptPasswordHasher } from './utils/password.js';

export interface Container {
  config: AppConfig;
  logger: Logger;
  crypto: CryptoService;
  userRepository: UserRepository;
  userService: UserService;
  authService: AuthService;
}

export function createContainer(config: AppConfig): Container {
  const logger = createLogger(config.logLevel);
  const crypto = new CryptoService(config.keyring, config.blindIndexKey);
  const userRepository = new MongooseUserRepository();
  const passwordHasher = new BcryptPasswordHasher(config.bcryptRounds);

  const userService = new UserService({ userRepository, crypto, passwordHasher });
  const authService = new AuthService({
    userRepository,
    crypto,
    passwordHasher,
    jwt: config.jwt,
  });

  return {
    config,
    logger,
    crypto,
    userRepository,
    userService,
    authService,
  };
}
