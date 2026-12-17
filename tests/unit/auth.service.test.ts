import jwt from 'jsonwebtoken';
import { AuthService } from '../../src/services/auth.service.js';
import { UserService } from '../../src/services/user.service.js';
import { CryptoService, parseEncryptionKey } from '../../src/utils/crypto.js';
import { BcryptPasswordHasher } from '../../src/utils/password.js';
import { InMemoryUserRepository } from '../helpers/in-memory-user.repository.js';
import { TEST_BLIND_INDEX_KEY, buildTestConfig } from '../helpers/harness.js';

async function setup() {
  const config = buildTestConfig();
  const repository = new InMemoryUserRepository();
  const crypto = new CryptoService(config.keyring, parseEncryptionKey(TEST_BLIND_INDEX_KEY));
  const passwordHasher = new BcryptPasswordHasher(config.bcryptRounds);
  const userService = new UserService({ userRepository: repository, crypto, passwordHasher });
  const authService = new AuthService({
    userRepository: repository,
    crypto,
    passwordHasher,
    jwt: config.jwt,
  });

  const admin = await userService.create({
    nombre: 'Admin',
    email: 'Admin@Example.com',
    password: 'Admin1234!',
    rol: 'ADMIN',
  });

  return { config, repository, crypto, passwordHasher, userService, authService, admin };
}

describe('AuthService.login', () => {
  it('devuelve un JWT valido y verifica su firma, expiracion y rol', async () => {
    const { authService, admin } = await setup();

    const result = await authService.login({
      email: '  ADMIN@example.com ',
      password: 'Admin1234!',
    });

    expect(result.tokenType).toBe('Bearer');
    expect(result.expiresIn).toBe('1h');
    expect(typeof result.accessToken).toBe('string');

    const decoded = jwt.decode(result.accessToken) as jwt.JwtPayload;
    expect(decoded.sub).toBe(admin.id);
    expect(decoded.rol).toBe('ADMIN');
    expect(typeof decoded.exp).toBe('number');
    expect(decoded.iss).toBe('users-api');
    expect(decoded.aud).toBe('users-api-clients');

    expect(authService.verifyAccessToken(result.accessToken)).toEqual({
      id: admin.id,
      rol: 'ADMIN',
    });
  });

  it('rechaza credenciales invalidas con 401 (password incorrecta o email inexistente)', async () => {
    const { authService } = await setup();

    await expect(
      authService.login({ email: 'admin@example.com', password: 'WrongPassword' }),
    ).rejects.toMatchObject({ statusCode: 401, code: 'UNAUTHORIZED' });

    await expect(
      authService.login({ email: 'noexiste@example.com', password: 'Admin1234!' }),
    ).rejects.toMatchObject({ statusCode: 401, code: 'UNAUTHORIZED' });
  });

  it('rechaza con 403 a un usuario inactivo', async () => {
    const { authService, userService } = await setup();
    await userService.create({
      nombre: 'Inactivo',
      email: 'inactivo@example.com',
      password: 'Password123!',
      estatus: 'INACTIVO',
    });

    await expect(
      authService.login({ email: 'inactivo@example.com', password: 'Password123!' }),
    ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
  });
});

describe('AuthService.verifyAccessToken', () => {
  it('rechaza tokens expirados, firmados con otro secreto o con rol invalido', async () => {
    const { authService, config, admin } = await setup();

    const expired = jwt.sign({ rol: 'ADMIN' }, config.jwt.secret, {
      subject: admin.id,
      expiresIn: -10,
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
    });
    expect(() => authService.verifyAccessToken(expired)).toThrow(/Token invalido o expirado/);

    const wrongSecret = jwt.sign({ rol: 'ADMIN' }, 'otro-secreto-suficientemente-largo-1234', {
      subject: admin.id,
      expiresIn: '1h',
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
    });
    expect(() => authService.verifyAccessToken(wrongSecret)).toThrow(/Token invalido o expirado/);

    const wrongRole = jwt.sign({ rol: 'SUPERADMIN' }, config.jwt.secret, {
      subject: admin.id,
      expiresIn: '1h',
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
    });
    expect(() => authService.verifyAccessToken(wrongRole)).toThrow(/Token invalido o expirado/);

    expect(() => authService.verifyAccessToken('token-malformado')).toThrow(
      /Token invalido o expirado/,
    );
  });
});
