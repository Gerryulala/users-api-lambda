import { loadConfig } from '../../src/config/env.js';

const VALID_ENV: NodeJS.ProcessEnv = {
  MONGODB_URI: 'mongodb://127.0.0.1:27017/users_api',
  JWT_SECRET: 'test-secret-key-with-at-least-32-characters!!',
  ENCRYPTION_KEY: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  BLIND_INDEX_KEY: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
};

describe('loadConfig', () => {
  it('carga una configuracion valida y aplica valores por defecto', () => {
    const config = loadConfig(VALID_ENV);

    expect(config.port).toBe(3000);
    expect(config.nodeEnv).toBe('development');
    expect(config.logLevel).toBe('info');
    expect(config.mongo).toEqual({
      uri: 'mongodb://127.0.0.1:27017/users_api',
      tls: false,
    });
    expect(config.jwt.expiresIn).toBe('1h');
    expect(config.jwt.issuer).toBe('users-api');
    expect(config.bcryptRounds).toBe(10);
    expect(config.keyring.currentVersion).toBe(1);
    expect(config.keyring.keys.get(1)).toHaveLength(32);
  });

  it('soporta rotacion de llave con version actual y llaves anteriores', () => {
    const config = loadConfig({
      ...VALID_ENV,
      ENCRYPTION_KEY_VERSION: '2',
      ENCRYPTION_KEY: '2222222222222222222222222222222222222222222222222222222222222222',
      ENCRYPTION_PREVIOUS_KEYS:
        '{"1":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}',
    });

    expect(config.keyring.currentVersion).toBe(2);
    expect(Array.from(config.keyring.keys.keys()).sort()).toEqual([1, 2]);
  });

  it('interpreta MONGODB_TLS y MONGODB_DB_NAME', () => {
    const config = loadConfig({
      ...VALID_ENV,
      MONGODB_TLS: 'true',
      MONGODB_DB_NAME: 'users_db',
      PORT: '8080',
    });
    expect(config.mongo.tls).toBe(true);
    expect(config.mongo.dbName).toBe('users_db');
    expect(config.port).toBe(8080);

    const emptyDbName = loadConfig({ ...VALID_ENV, MONGODB_DB_NAME: '' });
    expect(emptyDbName.mongo.dbName).toBeUndefined();
  });

  it('falla con mensajes claros si faltan variables o son invalidas', () => {
    expect(() => loadConfig({ ...VALID_ENV, JWT_SECRET: 'corta' })).toThrow(
      /Configuracion invalida.*JWT_SECRET/,
    );
    const withoutMongo: NodeJS.ProcessEnv = { ...VALID_ENV };
    delete withoutMongo['MONGODB_URI'];
    expect(() => loadConfig(withoutMongo)).toThrow(/MONGODB_URI/);
    expect(() => loadConfig({ ...VALID_ENV, ENCRYPTION_KEY: '1234' })).toThrow(/32 bytes/);
    expect(() =>
      loadConfig({ ...VALID_ENV, ENCRYPTION_PREVIOUS_KEYS: 'no-es-json' }),
    ).toThrow(/ENCRYPTION_PREVIOUS_KEYS/);
  });
});
