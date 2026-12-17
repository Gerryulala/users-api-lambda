import jwt, { type SignOptions } from 'jsonwebtoken';
import type { AuthActor, LoginInput, LoginResult } from '../domain/auth.js';
import type { JwtConfig } from '../config/env.js';
import type { UserRepository } from '../repositories/user.repository.js';
import type { CryptoService } from '../utils/crypto.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';
import type { PasswordHasher } from '../utils/password.js';
import { normalizeEmail } from './user.service.js';

export interface AuthServiceDeps {
  userRepository: UserRepository;
  crypto: CryptoService;
  passwordHasher: PasswordHasher;
  jwt: JwtConfig;
}

export class AuthService {
  private readonly userRepository: UserRepository;
  private readonly crypto: CryptoService;
  private readonly passwordHasher: PasswordHasher;
  private readonly jwtConfig: JwtConfig;

  constructor(deps: AuthServiceDeps) {
    this.userRepository = deps.userRepository;
    this.crypto = deps.crypto;
    this.passwordHasher = deps.passwordHasher;
    this.jwtConfig = deps.jwt;
  }

  async login(input: LoginInput): Promise<LoginResult> {
    const emailHash = this.crypto.blindIndex(normalizeEmail(input.email));
    const user = await this.userRepository.findByEmailHash(emailHash);
    if (!user) {
      throw new UnauthorizedError('Credenciales invalidas');
    }

    const passwordMatches = await this.passwordHasher.compare(input.password, user.passwordHash);
    if (!passwordMatches) {
      throw new UnauthorizedError('Credenciales invalidas');
    }

    if (user.estatus !== 'ACTIVO') {
      throw new ForbiddenError('El usuario esta inactivo');
    }

    const accessToken = this.signAccessToken({ id: user.id, rol: user.rol });
    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: this.jwtConfig.expiresIn,
    };
  }

  signAccessToken(actor: AuthActor): string {
    const options: SignOptions = {
      subject: actor.id,
      expiresIn: this.jwtConfig.expiresIn as unknown as NonNullable<SignOptions['expiresIn']>,
      issuer: this.jwtConfig.issuer,
      audience: this.jwtConfig.audience,
      algorithm: 'HS256',
    };
    return jwt.sign({ rol: actor.rol }, this.jwtConfig.secret, options);
  }

  verifyAccessToken(token: string): AuthActor {
    try {
      const decoded = jwt.verify(token, this.jwtConfig.secret, {
        issuer: this.jwtConfig.issuer,
        audience: this.jwtConfig.audience,
        algorithms: ['HS256'],
      });
      if (typeof decoded === 'string' || !decoded.sub) {
        throw new Error('Token sin subject');
      }
      const rol = (decoded as { rol?: unknown }).rol;
      if (rol !== 'ADMIN' && rol !== 'USER') {
        throw new Error('Rol invalido en token');
      }
      return { id: decoded.sub, rol };
    } catch {
      throw new UnauthorizedError('Token invalido o expirado');
    }
  }
}
